/**
 * CP5: Bars & Nightlife and Things to Do join the preset catalog (12 -> 14) through the existing engine:
 * the same catalog drives the New list sheet, list creation, Explore chips and quick save.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ inserts: [] as { table: string; rows: unknown }[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      insert: async (rows: unknown) => { h.inserts.push({ table, rows }); return { error: null }; },
      select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }), eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
      delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  },
}));
vi.mock('@/lib/itemDetails', () => ({ saveListFields: vi.fn(async () => ({ ok: true })) }));

import { MORE_PRESETS, V2_PRESETS, presetForIcon } from '@/lib/listPresets';
import { ALL_PLACES, EXPLORE_FILTERS, filterById, preferredPresetFor } from '@/lib/exploreFilters';
import { createListFromPreset } from '@/lib/listCreate';
import { compatibleDestinations, presetForItem, relatedDestinations } from '@/lib/quickSave';
import { savedForFilter, type SavedEntry } from '@/lib/mySaved';
import type { AddDestination } from '@/lib/addDestinations';
import type { CustomList } from '@/components/lists/CreateListDialog';

const ALL = [...V2_PRESETS, ...MORE_PRESETS];
const preset = (key: string) => ALL.find((p) => p.key === key)!;

// Apple's documented MapKit JS PointOfInterestCategory cases (developer.apple.com/documentation/mapkitjs/pointofinterestcategory).
const APPLE_POI = new Set([
  'Airport', 'AmusementPark', 'AnimalService', 'Aquarium', 'ATM', 'AutomotiveRepair', 'Bakery', 'Bank', 'Baseball', 'Basketball', 'Beach',
  'Beauty', 'Bowling', 'Brewery', 'Cafe', 'Campground', 'CarRental', 'Castle', 'ConventionCenter', 'Distillery', 'EVCharger', 'Fairground',
  'FireStation', 'Fishing', 'FitnessCenter', 'FoodMarket', 'Fortress', 'GasStation', 'GoKart', 'Golf', 'Hiking', 'Hospital', 'Hotel',
  'Kayaking', 'Landmark', 'Laundry', 'Library', 'Mailbox', 'Marina', 'MiniGolf', 'MovieTheater', 'Museum', 'MusicVenue', 'NationalMonument',
  'NationalPark', 'Nightlife', 'Park', 'Parking', 'Pharmacy', 'Planetarium', 'Police', 'PostOffice', 'PublicTransport', 'Restaurant',
  'Restroom', 'RockClimbing', 'RVPark', 'School', 'SkatePark', 'Skating', 'Skiing', 'Soccer', 'Spa', 'Stadium', 'Store', 'Surfing',
  'Swimming', 'Tennis', 'Theater', 'University', 'Volleyball', 'Winery', 'Zoo',
]);

describe('the two new presets', () => {
  it('14 presets, every key and icon unique; the new two sit under More presets so the main grid stays six', () => {
    expect(ALL).toHaveLength(14);
    expect(new Set(ALL.map((p) => p.key)).size).toBe(14);
    expect(new Set(ALL.map((p) => p.icon)).size).toBe(14);
    expect(V2_PRESETS).toHaveLength(6);
    expect(MORE_PRESETS.slice(-2).map((p) => p.key)).toEqual(['bars_nightlife', 'things_to_do']);
  });

  it('Bars & Nightlife is configured as specified', () => {
    expect(preset('bars_nightlife')).toMatchObject({
      label: 'Bars & Nightlife', suggestedName: 'Bars & Nightlife', icon: '🍹', statuses: ['Want to Go', 'Been'], defaultView: 'list',
      config: { show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10', show_notes: true, show_photos: true },
    });
    expect(preset('bars_nightlife').categories.map((c) => c.name)).toEqual(['Cocktail Bar', 'Pub', 'Wine Bar', 'Rooftop Bar', 'Brewery', 'Nightclub', 'Lounge', 'Other']);
    expect(filterById('bars_nightlife')!.view).toBe('map');
  });

  it('Things to Do is configured as specified', () => {
    expect(preset('things_to_do')).toMatchObject({
      label: 'Things to Do', suggestedName: 'Things to Do', icon: '🎟️', statuses: ['Want to Do', 'Done'], defaultView: 'list',
      config: { show_location: true, show_price: true, price_mode: 'manual', show_rating: true, rating_mode: 'scale_10', show_notes: true, show_photos: true },
    });
    expect(preset('things_to_do').categories.map((c) => c.name)).toEqual([
      'Museums & Galleries', 'Outdoors & Nature', 'Sports & Activities', 'Entertainment', 'Landmarks & Attractions', 'Experiences', 'Other',
    ]);
    expect(filterById('things_to_do')!.view).toBe('map');
  });

  it('Bars & Nightlife (venues) stays distinct from Drinks, Wines and Beers (what\'s in the glass)', () => {
    expect(preset('drinks')).toMatchObject({ icon: '🍸', layout: 'tasting', config: { show_location: false } });
    expect(filterById('drinks')!.view).toBe('list');
    expect(filterById('wines')!.view).toBe('list');
    expect(filterById('beers')!.view).toBe('list');
    expect(presetForIcon('🍹')?.key).toBe('bars_nightlife');
    expect(presetForIcon('🍸')?.key).toBe('drinks');
  });

  it.each(['bars_nightlife', 'things_to_do'])('%s creates through the existing list creation, with its statuses and categories', async (key) => {
    h.inserts = [];
    const p = preset(key);
    const result = await createListFromPreset('me', p, 'My list', { id: `id-${key}` });
    expect(result).toMatchObject({ status: 'created', id: `id-${key}` });
    const list = h.inserts.find((i) => i.table === 'custom_lists')!.rows as Record<string, unknown>;
    expect(list).toMatchObject({ id: `id-${key}`, name: 'My list', icon: p.icon, ...p.config });
    expect((h.inserts.find((i) => i.table === 'custom_list_statuses')!.rows as { name: string }[]).map((s) => s.name)).toEqual(p.statuses);
    expect((h.inserts.find((i) => i.table === 'custom_list_types')!.rows as { name: string }[]).map((s) => s.name)).toEqual(p.categories.map((c) => c.name));
  });

  it('chosen chips are honoured: a deselected category or field is never created', async () => {
    h.inserts = [];
    const p = preset('bars_nightlife');
    await createListFromPreset('me', p, 'Bars', { id: 'b2', selection: { statuses: ['Want to Go'], categories: ['Pub', 'Lounge'], tracks: { show_photos: false } } });
    expect(h.inserts.find((i) => i.table === 'custom_lists')!.rows).toMatchObject({ show_photos: false });
    expect((h.inserts.find((i) => i.table === 'custom_list_statuses')!.rows as { name: string }[]).map((s) => s.name)).toEqual(['Want to Go']);
    expect((h.inserts.find((i) => i.table === 'custom_list_types')!.rows as { name: string }[]).map((s) => s.name)).toEqual(['Pub', 'Lounge']);
  });
});

describe('Explore category mappings', () => {
  it('use only categories Apple documents', () => {
    for (const f of EXPLORE_FILTERS) for (const c of f.poiCategories) expect(APPLE_POI.has(c), `${f.id}: ${c}`).toBe(true);
  });

  it('Bars & Nightlife finds nightlife venues and taprooms - not restaurants, cafés or sights', () => {
    expect(filterById('bars_nightlife')!.poiCategories).toEqual(['Nightlife', 'Brewery', 'Winery', 'Distillery']);
  });

  it('Things to Do finds attractions and activities - not restaurants, cafés, bars or shops', () => {
    const cats = filterById('things_to_do')!.poiCategories;
    for (const c of ['Museum', 'Landmark', 'Park', 'Theater', 'MusicVenue', 'Stadium', 'Bowling', 'MiniGolf', 'Hiking', 'Kayaking', 'Zoo']) expect(cats).toContain(c);
    for (const c of ['Restaurant', 'Cafe', 'Nightlife', 'Brewery', 'Store', 'Hotel']) expect(cats).not.toContain(c);
  });

  it('Travel\'s discovery is unchanged', () => {
    expect(filterById('travel')!.poiCategories).toEqual([
      'Landmark', 'Museum', 'NationalPark', 'NationalMonument', 'Park', 'Beach', 'Castle', 'Fortress', 'Aquarium', 'Zoo', 'AmusementPark', 'Planetarium',
    ]);
  });

  it('All Places now includes nightlife and activity places', () => {
    for (const c of ['Nightlife', 'Brewery', 'Bowling', 'Theater', 'Restaurant', 'Cafe', 'Store', 'Museum']) expect(ALL_PLACES.poiCategories).toContain(c);
  });
});

describe('Travel and Things to Do overlap', () => {
  it('under All Places an individual attraction goes to Things to Do; on a chip, the chip decides', () => {
    expect(preferredPresetFor('Museum')).toBe('things_to_do');
    expect(preferredPresetFor('Bowling')).toBe('things_to_do');
    expect(preferredPresetFor('Nightlife')).toBe('bars_nightlife');
    expect(preferredPresetFor('Brewery')).toBe('bars_nightlife');
    expect(preferredPresetFor('Cafe')).toBe('coffee_shops');
    expect(preferredPresetFor('Hotel')).toBeNull();
    expect(presetForItem({ presetKey: null, category: 'Museum' }, 'all')).toBe('things_to_do');
    expect(presetForItem({ presetKey: null, category: 'Museum' }, 'travel')).toBe('travel');
    expect(presetForItem({ presetKey: null, category: 'Museum' }, 'things_to_do')).toBe('things_to_do');
  });

  const l = (id: string, name: string, icon: string): AddDestination =>
    ({ kind: 'custom', key: `custom:${id}`, label: name, icon, list: { id, name, icon } as CustomList });
  const lists = { custom: [l('t', 'Japan trip', '🌍'), l('d', 'Weekend plans', '🎟️'), l('x', 'Old list', '📋')], shared: [] };

  it('Travel lists are offered for a thing to do (and the reverse) - but never as the default', () => {
    expect(compatibleDestinations(lists, 'things_to_do', []).map((d) => d.label)).toEqual(['Weekend plans']);
    expect(relatedDestinations(lists, 'things_to_do', []).map((d) => d.label)).toEqual(['Japan trip']);
    expect(compatibleDestinations(lists, 'travel', []).map((d) => d.label)).toEqual(['Japan trip']);
    expect(relatedDestinations(lists, 'travel', []).map((d) => d.label)).toEqual(['Weekend plans']);
    expect(relatedDestinations(lists, 'bars_nightlife', [])).toEqual([]);
  });

  it('bars saved in My Restaurants show under Bars & Nightlife, not Restaurants; Travel and Drinks items are untouched', () => {
    const e = (key: string, over: Partial<SavedEntry>): SavedEntry => ({
      key, source: 'restaurants', listId: null, listName: 'My Restaurants', listIcon: '🍽️', presetKey: 'restaurants', name: key, address: null,
      latitude: 41.9, longitude: -87.6, appleId: null, status: null, rating: null, placeKinds: [], ...over,
    });
    const saved = [
      e('bar', { placeKinds: ['drinks'] }),
      e('bistro', { placeKinds: ['food'] }),
      e('wine-bar-with-food', { placeKinds: ['food', 'drinks'] }),
      e('trip', { source: 'list', listId: 't', presetKey: 'travel' }),
      e('negroni', { source: 'list', listId: 'd', presetKey: 'drinks', latitude: null, longitude: null }),
    ];
    const keys = (id: string) => savedForFilter(saved, id).map((x) => x.key);
    expect(keys('bars_nightlife')).toEqual(['bar', 'wine-bar-with-food']);
    expect(keys('restaurants')).toEqual(['bistro', 'wine-bar-with-food']);
    expect(keys('travel')).toEqual(['trip']);
    expect(keys('drinks')).toEqual(['negroni']);
    expect(keys('things_to_do')).toEqual([]);
  });
});
