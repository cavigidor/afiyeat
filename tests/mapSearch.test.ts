/**
 * CP3: Explore's chips come from the preset catalog, and its Apple Maps search keeps only results that
 * genuinely match the chip. MapKit JS is replaced by a small fake that returns mixed categories.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ poiResults: [] as unknown[], searchResults: [] as unknown[], error: null as unknown, lastFilter: null as unknown, lastRegion: null as unknown }));

vi.mock('@/lib/appleMaps', () => {
  class Coordinate { constructor(public latitude: number, public longitude: number) {} }
  class CoordinateSpan { constructor(public latitudeDelta: number, public longitudeDelta: number) {} }
  class CoordinateRegion { constructor(public center: Coordinate, public span: CoordinateSpan) {} }
  const mk = {
    Coordinate, CoordinateSpan, CoordinateRegion,
    PointOfInterestCategory: new Proxy({}, { get: (_t, k) => (String(k) === 'NotACategory' ? undefined : String(k)) }),
    PointOfInterestFilter: { including: (cats: string[]) => ({ cats }) },
    PointsOfInterestSearch: class {
      constructor(private o: { region: unknown; pointOfInterestFilter: unknown }) { h.lastFilter = o.pointOfInterestFilter; h.lastRegion = o.region; }
      search(cb: (e: unknown, d: unknown) => void) { cb(h.error, { places: h.poiResults }); }
    },
    Search: class {
      search(_q: string, cb: (e: unknown, d: unknown) => void) { cb(h.error, { places: h.searchResults }); }
    },
    Geocoder: class {
      reverseLookup(_c: unknown, cb: (e: unknown, d: unknown) => void) { cb(null, { results: [{ locality: 'Lisbon' }] }); }
    },
  };
  return { loadMapKit: async () => mk };
});

import { EXPLORE_FILTERS, ALL_PLACES, filterById, filterFromSearch, matchesFilter, explorePath } from '@/lib/exploreFilters';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { areaName, movedEnough, searchMap, searchPoisInRegion } from '@/lib/mapSearch';
import { savedForFilter, type SavedEntry } from '@/lib/mySaved';

const poi = (id: string, name: string, category: string | null, lat = 41.9, lng = -87.63) => ({
  id, name, formattedAddress: `${name} St`, pointOfInterestCategory: category, coordinate: { latitude: lat, longitude: lng },
});
const REGION = { lat: 41.9, lng: -87.63, latDelta: 0.04, lngDelta: 0.04 };

beforeEach(() => {
  h.poiResults = [];
  h.searchResults = [];
  h.error = null;
});

describe('Explore chips come from the preset catalog', () => {
  it('has All Places first, then exactly one chip per preset, with the preset label and icon', () => {
    expect(EXPLORE_FILTERS[0]).toMatchObject({ id: 'all', label: 'All Places', view: 'map' });
    const presets = [...V2_PRESETS, ...MORE_PRESETS];
    expect(EXPLORE_FILTERS).toHaveLength(presets.length + 1);
    for (const p of presets) {
      const chips = EXPLORE_FILTERS.filter((f) => f.id === p.key);
      expect(chips, p.key).toHaveLength(1);
      expect(chips[0]).toMatchObject({ label: p.label, icon: p.icon, preset: p });
    }
  });

  it('shows each preset on the map or as a list, as the brief says', () => {
    const views = Object.fromEntries(EXPLORE_FILTERS.map((f) => [f.label, f.view]));
    expect(views).toEqual({
      'All Places': 'map', Restaurants: 'map', 'Coffee Shops': 'map', 'Bars & Nightlife': 'map', 'Things to Do': 'map', Stores: 'map', Travel: 'map',
      Movies: 'list', Shows: 'list', Books: 'list', 'Coffee Beans': 'list', Wines: 'list', Beers: 'list', Drinks: 'list', Concerts: 'list',
    });
    expect(EXPLORE_FILTERS.map((f) => f.label)).toEqual([
      'All Places', 'Restaurants', 'Coffee Shops', 'Bars & Nightlife', 'Things to Do', 'Stores', 'Travel',
      'Movies', 'Shows', 'Books', 'Coffee Beans', 'Wines', 'Beers', 'Drinks', 'Concerts',
    ]);
  });

  it('has no Ticketmaster Events chip (CP1)', () => {
    expect(EXPLORE_FILTERS.some((f) => /event/i.test(f.label))).toBe(false);
  });

  it('matches categories strictly: no shops under Restaurants, no restaurants under Coffee Shops, sights under Travel', () => {
    const f = (id: string) => filterById(id)!;
    expect(matchesFilter(f('restaurants'), 'Restaurant')).toBe(true);
    expect(matchesFilter(f('restaurants'), 'Store')).toBe(false);
    expect(matchesFilter(f('restaurants'), 'Cafe')).toBe(false);
    expect(matchesFilter(f('coffee_shops'), 'Cafe')).toBe(true);
    expect(matchesFilter(f('coffee_shops'), 'Restaurant')).toBe(false);
    expect(matchesFilter(f('stores'), 'Store')).toBe(true);
    expect(matchesFilter(f('travel'), 'Museum')).toBe(true);
    expect(matchesFilter(f('travel'), 'Landmark')).toBe(true);
    expect(matchesFilter(f('travel'), 'Restaurant')).toBe(false);
    expect(matchesFilter(f('restaurants'), null)).toBe(false);
    expect(ALL_PLACES.poiCategories).toEqual(expect.arrayContaining(['Restaurant', 'Cafe', 'Store', 'Museum']));
  });

  it('reads ?f= and keeps pre-CP3 ?c= links working', () => {
    expect(filterFromSearch('?f=wines')).toBe('wines');
    expect(filterFromSearch('?f=nonsense')).toBeNull();
    expect(filterFromSearch('?c=all')).toBe('all');
    expect(filterFromSearch('?c=food')).toBe('restaurants');
    expect(filterFromSearch('?c=coffee')).toBe('coffee_shops');
    // The old Bars & Drinks place category opens Bars & Nightlife (CP5), not the Drinks list preset.
    expect(filterFromSearch('?c=drinks')).toBe('bars_nightlife');
    expect(filterFromSearch('?c=events&q=jazz')).toBe('all');
    expect(filterFromSearch('')).toBeNull();
    expect(explorePath('all')).toBe('/explore');
    expect(explorePath('travel')).toBe('/explore?f=travel');
  });
});

describe('Apple Maps search on Explore', () => {
  it('searches the given area with the chip\'s categories and drops anything else Apple returns', async () => {
    h.poiResults = [poi('A1', 'Osteria', 'Restaurant'), poi('A2', 'Shoe Shop', 'Store'), poi('A3', 'Mystery', null), poi('A1', 'Osteria', 'Restaurant')];
    const places = await searchPoisInRegion(['Restaurant'], REGION);
    expect(places.map((p) => p.name)).toEqual(['Osteria']);
    expect(places[0]).toMatchObject({ appleId: 'A1', category: 'Restaurant', address: 'Osteria St', latitude: 41.9 });
    expect(h.lastFilter).toEqual({ cats: ['Restaurant'] });
    expect(h.lastRegion).toMatchObject({ center: { latitude: 41.9, longitude: -87.63 }, span: { latitudeDelta: 0.04 } });
  });

  it('treats "no results" as an empty area, and a real failure as an error', async () => {
    h.error = new Error('No results found');
    await expect(searchPoisInRegion(['Cafe'], REGION)).resolves.toEqual([]);
    h.error = new Error('Network down');
    await expect(searchPoisInRegion(['Cafe'], REGION)).rejects.toThrow("Couldn't search the map right now.");
  });

  it('a search for a city moves the map there', async () => {
    h.searchResults = [{ name: 'Lisbon', locality: 'Lisbon', coordinate: { latitude: 38.72, longitude: -9.14 }, region: { center: { latitude: 38.72, longitude: -9.14 }, span: { latitudeDelta: 0.2, longitudeDelta: 0.2 } } }];
    await expect(searchMap('Lisbon', ['Restaurant'], REGION)).resolves.toEqual({
      kind: 'area', label: 'Lisbon', region: { lat: 38.72, lng: -9.14, latDelta: 0.2, lngDelta: 0.2 },
    });
  });

  it('a search for a place keeps only matches in the chip\'s categories', async () => {
    h.searchResults = [poi('C1', 'Blue Bottle', 'Cafe'), poi('R1', 'Blue Plate', 'Restaurant')];
    const result = await searchMap('blue', ['Cafe'], REGION);
    expect(result).toMatchObject({ kind: 'places', places: [{ name: 'Blue Bottle' }] });
    h.searchResults = [poi('R1', 'Blue Plate', 'Restaurant')];
    await expect(searchMap('blue', ['Cafe'], REGION)).resolves.toEqual({ kind: 'none' });
    await expect(searchMap('b', ['Cafe'], REGION)).resolves.toEqual({ kind: 'none' });
  });

  it('names the area on screen', async () => {
    await expect(areaName(REGION)).resolves.toBe('Lisbon');
  });

  it('offers Search this area only after a real move or zoom', () => {
    expect(movedEnough(REGION, { ...REGION, lat: REGION.lat + 0.002 })).toBe(false);
    expect(movedEnough(REGION, { ...REGION, lat: REGION.lat + 0.03 })).toBe(true);
    expect(movedEnough(REGION, { ...REGION, latDelta: 0.12, lngDelta: 0.12 })).toBe(true);
  });
});

describe('your saved places per chip', () => {
  const entry = (over: Partial<SavedEntry>): SavedEntry => ({
    key: over.key ?? 'k', source: 'list', listId: 'l', listName: 'List', listIcon: '📋', presetKey: null, name: 'x', address: null,
    latitude: 41.9, longitude: -87.6, appleId: null, status: null, rating: null, placeKinds: [], ...over,
  });
  const saved = [
    entry({ key: 'r1', source: 'restaurants', listId: null, presetKey: 'restaurants', placeKinds: ['food'] }),
    entry({ key: 'r2', source: 'restaurants', listId: null, presetKey: 'restaurants', placeKinds: ['coffee'] }),
    entry({ key: 'i1', presetKey: 'stores' }),
    entry({ key: 'i2', presetKey: 'wines', latitude: null, longitude: null }),
    entry({ key: 'i3', presetKey: null }),
  ];
  it('puts each saved item under the chip it belongs to', () => {
    const keys = (id: string) => savedForFilter(saved, id).map((e) => e.key);
    expect(keys('restaurants')).toEqual(['r1']);
    expect(keys('coffee_shops')).toEqual(['r2']);
    expect(keys('stores')).toEqual(['i1']);
    expect(keys('wines')).toEqual(['i2']);
    // All Places: everything with a location, older lists included.
    expect(keys('all')).toEqual(['r1', 'r2', 'i1', 'i3']);
  });
});
