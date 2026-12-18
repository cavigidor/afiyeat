/**
 * CP3: Explore is the main screen. The map (a stand-in here that records what it's given) is created once
 * and kept across chips; results follow the chip and the area searched; list presets show the person's
 * own items and lists others chose to share; and location, empty and failed states are all handled.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapPlace, MapRegion } from '@/lib/mapSearch';
import type { SavedEntry } from '@/lib/mySaved';

type MapProps = {
  points: { id: string; name: string }[];
  onSelect?: (id: string) => void;
  onViewportChange?: (v: { center: { lat: number; lng: number }; northEast: { lat: number; lng: number } }) => void;
  onReady?: () => void;
  controllerRef?: { current: unknown };
  children?: React.ReactNode;
  onFeatureSelect?: (f: { appleId: string | null; name: string; latitude: number; longitude: number; category: string | null }, annotation: unknown) => void;
  onFeatureDeselect?: (annotation: unknown) => void;
  userLocation?: { latitude: number; longitude: number } | null;
  rotatable?: boolean;
};

const h = vi.hoisted(() => ({
  pois: vi.fn(),
  searchMap: vi.fn(),
  saved: [] as unknown[],
  community: [] as unknown[],
  granted: null as { lat: number; lng: number } | null,
  requestLocation: vi.fn(),
  mapMounts: 0,
  props: null as MapProps | null,
  region: null as MapRegion | null,
  added: null as unknown,
  userId: 'me',
  quick: null as null | { item: unknown; filterId: unknown; savedKeys: string[] },
  rpc: vi.fn(),
  invoke: vi.fn(),
  eqCalls: [] as unknown[][],
  ownLists: [] as { id: string; icon: string }[],
  lookup: vi.fn(),
  live: null as { latitude: number; longitude: number } | null,
  liveAllowed: null as boolean | null,
  grantedArgs: [] as unknown[][],
  liveArgs: [] as unknown[][],
  clearSelection: vi.fn(),
}));

vi.mock('@/lib/mapSearch', async (orig) => ({
  ...(await orig<typeof import('@/lib/mapSearch')>()),
  searchPoisInRegion: h.pois,
  searchMap: h.searchMap,
  areaName: async () => 'Chicago',
  lookupApplePlace: vi.fn(),
  resolveMapFeature: h.lookup,
}));
vi.mock('@/hooks/useLiveLocation', () => ({
  useLiveLocation: (...args: unknown[]) => {
    h.liveArgs.push(args);
    return { coords: h.live, allowed: h.liveAllowed ?? (h.live ? true : null) };
  },
}));
vi.mock('@/lib/mySaved', async (orig) => ({ ...(await orig<typeof import('@/lib/mySaved')>()), fetchMySaved: async () => h.saved }));
vi.mock('@/lib/discovery', async (orig) => ({ ...(await orig<typeof import('@/lib/discovery')>()), fetchDiscoveryPlaces: async () => h.community }));
vi.mock('@/hooks/useGrantedLocation', () => ({
  useGrantedLocation: (...args: unknown[]) => { h.grantedArgs.push(args); return { data: h.granted, isFetched: true }; },
  grantedLocationKey: (account: string | null) => ['granted-location', account],
}));
vi.mock('@/hooks/useLocationPermission', () => ({ useLocationPermission: () => ({ requestLocation: h.requestLocation }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: h.userId }, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/explore/PlaceDetailSheet', () => ({ PlaceDetailSheet: () => null }));
vi.mock('@/components/explore/AddExplorePlaceDialog', () => ({
  AddExplorePlaceDialog: ({ open, place }: { open: boolean; place: unknown }) => {
    if (open) h.added = place;
    return open ? <div>add-to-list-dialog</div> : null;
  },
}));
vi.mock('@/components/explore/QuickSaveSheet', () => ({
  QuickSaveSheet: ({ item, filterId, savedKeys }: { item: unknown; filterId: unknown; savedKeys: string[] }) => {
    h.quick = item ? { item, filterId, savedKeys } : null;
    return item ? <div>quick-save-sheet</div> : null;
  },
}));
vi.mock('@/components/shared/LocationDeniedDialog', () => ({
  LocationDeniedDialog: ({ open }: { open: boolean }) => (open ? <div>location-denied</div> : null),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    from: (table: string) => ({
      select: () => ({
        eq: (col: string, val: unknown) => {
          h.eqCalls.push([table, col, val]);
          return { order: async () => ({ data: h.ownLists, error: null }) };
        },
      }),
    }),
  },
}));
vi.mock('@/components/maps/PlaceMap', async () => {
  const React = await import('react');
  return {
    PlaceMap: (props: MapProps) => {
      h.props = props;
      React.useEffect(() => {
        h.mapMounts += 1;
        props.controllerRef!.current = {
          setRegion: (r: MapRegion) => {
            h.region = r;
            h.props?.onViewportChange?.({ center: { lat: r.lat, lng: r.lng }, northEast: { lat: r.lat + r.latDelta / 2, lng: r.lng + r.lngDelta / 2 } });
          },
          getRegion: () => h.region,
          clearSelection: h.clearSelection,
        };
        props.onReady?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div data-testid="map">
          {props.points.map((p) => (
            <button key={p.id} type="button" data-testid="pin" onClick={() => props.onSelect?.(p.id)}>{p.name}</button>
          ))}
          {props.children}
        </div>
      );
    },
  };
});

import Explore from '@/pages/Explore';
import { ALL_PLACES } from '@/lib/exploreFilters';
import { HOME_PATH, PRIMARY_TABS, RECIPES_PATH, resolveActiveTab } from '@/lib/navigation';
import { toDiscoveryPlace } from '@/lib/discovery';

const place = (id: string, name: string, category: string, lat = 41.9, lng = -87.63): MapPlace => ({
  id, appleId: id, name, address: `${name} St, Chicago`, latitude: lat, longitude: lng, category,
});
const savedEntry = (over: Partial<SavedEntry>): SavedEntry => ({
  key: 'k', source: 'list', listId: 'list-1', listName: 'Wines', listIcon: '🍷', presetKey: 'wines', name: 'Barolo',
  address: null, latitude: null, longitude: null, appleId: null, status: 'Tried', rating: { value: 9, outOf: 10 }, placeKinds: [], ...over,
});
const communityList = (over: Record<string, unknown>) => ({
  list_id: 'l', list_name: 'List', list_icon: '🍷', item_count: 4, user_id: 'alex', username: 'alex', display_name: 'Alex',
  avatar_emoji: '🐼', avatar_color: '#000', is_anonymous: false, discovery_token: null, ...over,
});

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}

function tree(client: QueryClient, path: string, key = 'a') {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/explore" element={<Explore key={key} />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderExplore(path = '/explore', client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return { ...render(tree(client, path)), client };
}

const CHICAGO = { lat: 41.9, lng: -87.63 };

beforeEach(() => {
  vi.clearAllMocks();
  h.saved = [];
  h.community = [];
  h.granted = CHICAGO;
  h.mapMounts = 0;
  h.region = null;
  h.added = null;
  h.quick = null;
  h.userId = 'me';
  h.eqCalls = [];
  h.ownLists = [];
  h.pois.mockResolvedValue([place('R1', 'Osteria Lumen', 'Restaurant'), place('C1', 'Sip Coffee', 'Cafe', 41.901)]);
  h.rpc.mockResolvedValue({ data: [], error: null });
  h.lookup.mockResolvedValue(null);
  h.live = null;
  h.liveAllowed = null;
  h.grantedArgs = [];
  h.liveArgs = [];
});

describe('navigation', () => {
  it('Explore is where the app starts, and Home is no longer a tab', () => {
    expect(HOME_PATH).toBe('/explore');
    expect(PRIMARY_TABS.map((t) => t.label)).toEqual(['Explore', 'Lists', 'Activity', 'Profile']);
    expect(PRIMARY_TABS.map((t) => t.to)).toEqual(['/explore', '/my-lists', '/activity', '/profile']);
  });

  it('old Home links land on Explore; recipes keep a screen of their own under Lists', () => {
    const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(app).toMatch(/path="\/home" element={<Navigate to="\/explore" replace \/>}/);
    expect(app).toMatch(/path="\/recipes" element={<RecipesScreen \/>}/);
    expect(app).not.toMatch(/'\/home'/);
    expect(RECIPES_PATH).toBe('/recipes');
    expect(resolveActiveTab('/recipes')).toBe('/my-lists');
    // Deep links that predate CP3 still resolve to a tab.
    expect(resolveActiveTab('/explore')).toBe('/explore');
    expect(resolveActiveTab('/my-lists/abc')).toBe('/my-lists');
  });

  it('pre-CP3 Explore links: community lists open Lists -> Discover, recipes their own screen', async () => {
    renderExplore('/explore?c=lists&q=wine');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-lists?tab=discover&q=wine'));
  });

  it('pre-CP3 Explore -> Food -> Recipes opens Recipes', async () => {
    renderExplore('/explore?c=food&tab=recipes');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/recipes'));
  });
});

describe('the map', () => {
  it('opens on All Places around the person (when location is already allowed) and searches that area once', async () => {
    renderExplore();
    expect(screen.getByRole('tab', { name: /All Places/, selected: true })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Osteria Lumen', 'Sip Coffee']));
    expect(h.pois).toHaveBeenCalledTimes(1);
    expect(h.pois).toHaveBeenCalledWith(ALL_PLACES.poiCategories, expect.objectContaining({ lat: 41.9, lng: -87.63 }));
    expect(await screen.findByText('Chicago')).toBeTruthy();
  });

  it('switching chips searches the same area for that preset, without rebuilding the map', async () => {
    renderExplore();
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    h.pois.mockResolvedValue([place('K1', 'Ritual Roasters', 'Cafe')]);
    fireEvent.click(screen.getByRole('tab', { name: /Coffee Shops/ }));
    await waitFor(() => expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Ritual Roasters']));
    expect(h.pois).toHaveBeenLastCalledWith(['Cafe'], expect.objectContaining({ lat: 41.9, lng: -87.63 }));
    expect(h.mapMounts).toBe(1);
    expect(screen.getByTestId('where').textContent).toBe('/explore?f=coffee_shops');
  });

  it('Search this area appears after the map moves, and searches only when tapped', async () => {
    renderExplore('/explore?f=restaurants');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: /Search this area/ })).toBeNull();
    act(() => {
      h.region = { lat: 42.4, lng: -88.1, latDelta: 0.04, lngDelta: 0.04 };
      h.props!.onViewportChange!({ center: { lat: 42.4, lng: -88.1 }, northEast: { lat: 42.42, lng: -88.08 } });
    });
    expect(h.pois).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole('button', { name: /Search this area/ }));
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(2));
    expect(h.pois).toHaveBeenLastCalledWith(['Restaurant'], expect.objectContaining({ lat: 42.4, lng: -88.1 }));
  });

  it('searching a city moves the map there and shows that preset there', async () => {
    h.searchMap.mockResolvedValue({ kind: 'area', label: 'Lisbon', region: { lat: 38.72, lng: -9.14, latDelta: 0.1, lngDelta: 0.1 } });
    renderExplore('/explore?f=restaurants');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the map' }), { target: { value: 'Lisbon' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(h.pois).toHaveBeenLastCalledWith(['Restaurant'], expect.objectContaining({ lat: 38.72, lng: -9.14 })));
    expect(h.searchMap).toHaveBeenCalledWith('Lisbon', ['Restaurant'], expect.anything());
    expect(h.region).toMatchObject({ lat: 38.72 });
    expect(await screen.findByText('Lisbon')).toBeTruthy();
  });

  it('searching a place shows just the matches', async () => {
    h.searchMap.mockResolvedValue({ kind: 'places', places: [place('C9', 'Blue Bottle', 'Cafe')] });
    renderExplore('/explore?f=coffee_shops');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'blue bottle' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Blue Bottle']));
  });

  it('a search with no match says so', async () => {
    h.searchMap.mockResolvedValue({ kind: 'none' });
    renderExplore('/explore?f=stores');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(await screen.findByText('Nothing in Stores matches “zzz”.')).toBeTruthy();
  });

  it('an empty area says so instead of showing unrelated places', async () => {
    h.pois.mockResolvedValue([]);
    renderExplore('/explore?f=travel');
    expect(await screen.findByText('No places found in this area. Try moving the map or searching.')).toBeTruthy();
    expect(screen.queryAllByTestId('pin')).toHaveLength(0);
  });

  it('a failed request can be retried', async () => {
    h.pois.mockRejectedValueOnce(new Error('offline'));
    renderExplore('/explore?f=restaurants');
    expect(await screen.findByText("Couldn't load places here.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByTestId('pin')).toHaveLength(2));
  });
});

describe('without location', () => {
  beforeEach(() => {
    h.granted = null;
  });

  it('still works: no prompt on launch, a hint to search, and nothing fetched for an arbitrary place', async () => {
    renderExplore();
    expect(await screen.findByText('Search a city or neighborhood, or use your location.')).toBeTruthy();
    expect(h.pois).not.toHaveBeenCalled();
    expect(h.requestLocation).not.toHaveBeenCalled();
  });

  it('starts around the person\'s saved places when it has nothing else', async () => {
    h.saved = [savedEntry({ key: 's1', source: 'restaurants', listId: null, presetKey: 'restaurants', name: 'Lou', latitude: 40.7, longitude: -74.0, placeKinds: ['food'] })];
    renderExplore();
    await waitFor(() => expect(h.pois).toHaveBeenCalledWith(ALL_PLACES.poiCategories, expect.objectContaining({ lat: 40.7, lng: -74.0 })));
  });

  it('a denied permission explains how to turn it on; an allowed one searches around the person', async () => {
    h.requestLocation.mockResolvedValueOnce({ coords: null, wasDenied: true });
    renderExplore();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to my location' }));
    expect(await screen.findByText('location-denied')).toBeTruthy();
    h.requestLocation.mockResolvedValueOnce({ coords: { latitude: 47.6, longitude: -122.3 }, wasDenied: false });
    fireEvent.click(screen.getByRole('button', { name: 'Go to my location' }));
    await waitFor(() => expect(h.pois).toHaveBeenCalledWith(ALL_PLACES.poiCategories, expect.objectContaining({ lat: 47.6, lng: -122.3 })));
  });
});

describe('preview and save', () => {
  it('a pin opens a compact preview with its category, address, Afiyeat rating (labelled) and the existing save form', async () => {
    h.community = [toDiscoveryPlace({
      place_id: 'p1', apple_place_id: 'R1', name: 'Osteria Lumen', address: 'x', latitude: 41.9, longitude: -87.63, category: 'Restaurant',
      price_level: 2, avg_rating: 8.5, rating_count: 3, contributor_count: 3,
    })];
    h.saved = [savedEntry({ key: 'mine', source: 'restaurants', listId: null, listName: 'My Restaurants', presetKey: 'restaurants', name: 'Osteria Lumen', appleId: 'R1', status: 'Been There', rating: { value: 8, outOf: 10 }, latitude: 41.9, longitude: -87.63, placeKinds: ['food'] })];
    renderExplore('/explore?f=restaurants');
    fireEvent.click((await screen.findAllByTestId('pin'))[0]);
    const preview = screen.getByRole('region', { name: 'Osteria Lumen preview' });
    expect(within(preview).getByText(/Restaurant · Osteria Lumen St, Chicago/)).toBeTruthy();
    expect(within(preview).getByText('8.5/10')).toBeTruthy();
    expect(within(preview).getByText(/3 ratings on Afiyeat/)).toBeTruthy();
    expect(within(preview).getByText(/Saved in My Restaurants · Been There · your rating 8\/10/)).toBeTruthy();
    // CP4: Save opens the quick save, which knows where it's already saved.
    fireEvent.click(within(preview).getByRole('button', { name: /Add to another list/ }));
    expect(screen.getByText('quick-save-sheet')).toBeTruthy();
    expect(h.quick).toMatchObject({ item: { appleId: 'R1', name: 'Osteria Lumen' }, filterId: 'restaurants', savedKeys: ['restaurants'] });
  });

  it('an Apple result is labelled as Apple Maps data and saves by its Apple ID', async () => {
    renderExplore('/explore?f=coffee_shops');
    fireEvent.click((await screen.findAllByText('Sip Coffee'))[0]);
    const preview = screen.getByRole('region', { name: 'Sip Coffee preview' });
    expect(within(preview).getByText('Place details from Apple Maps')).toBeTruthy();
    expect(within(preview).queryByText(/on Afiyeat/)).toBeNull();
    fireEvent.click(within(preview).getByRole('button', { name: /Add to a list/ }));
    expect(h.quick).toMatchObject({ item: { appleId: 'C1', name: 'Sip Coffee', category: 'Cafe', address: 'Sip Coffee St, Chicago' }, filterId: 'coffee_shops', savedKeys: [] });
  });

  it('Saved shows only the person\'s own places, from anywhere, with no new search', async () => {
    h.saved = [
      savedEntry({ key: 'a', source: 'list', listId: 'l1', listName: 'Shops I love', presetKey: 'stores', name: 'Thread & Needle', latitude: 41.95, longitude: -87.62 }),
      savedEntry({ key: 'b', source: 'list', listId: 'l2', listName: 'Wines', presetKey: 'wines', name: 'Barolo' }),
    ];
    renderExplore('/explore?f=stores');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    await waitFor(() => expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Thread & Needle']));
    expect(h.pois).toHaveBeenCalledTimes(1);
  });

  it('the results list shows the same places as the map', async () => {
    renderExplore();
    fireEvent.click(await screen.findByRole('button', { name: '2 results' }));
    expect(screen.getAllByRole('button', { name: /Osteria Lumen|Sip Coffee/ }).length).toBeGreaterThanOrEqual(2);
  });
});

describe('list presets', () => {
  it('Wines: your own wines, then lists others chose to share - never your own or another preset\'s - with anonymous ones unattributed', async () => {
    h.saved = [savedEntry({ key: 'w1', name: 'Barolo Ravera' }), savedEntry({ key: 'b1', presetKey: 'books', listName: 'Books', name: 'Dune' })];
    h.rpc.mockResolvedValue({
      data: [
        communityList({ list_id: 'w-alex', list_name: 'Natural wines' }),
        communityList({ list_id: null, user_id: null, username: null, display_name: null, is_anonymous: true, discovery_token: 'tok', list_name: 'Bottles under $25' }),
        communityList({ list_id: 'b-alex', list_icon: '📚', list_name: 'Books I love' }),
        communityList({ list_id: 'w-me', user_id: 'me', list_name: 'My own wines' }),
      ],
      error: null,
    });
    renderExplore('/explore?f=wines');
    const yours = await screen.findByRole('region', { name: 'Your wines' });
    expect(within(yours).getByText('Barolo Ravera')).toBeTruthy();
    expect(within(yours).queryByText('Dune')).toBeNull();
    const shared = screen.getByRole('region', { name: 'Shared on Afiyeat' });
    await waitFor(() => expect(within(shared).getByText('Natural wines')).toBeTruthy());
    expect(within(shared).getByText('Bottles under $25')).toBeTruthy();
    expect(within(shared).queryByText('Books I love')).toBeNull();
    expect(within(shared).queryByText('My own wines')).toBeNull();
    const anon = within(shared).getByRole('link', { name: /Bottles under \$25, anonymous list/ });
    expect(within(anon).getByText('Anonymous')).toBeTruthy();
    expect(within(anon).queryByText('Alex')).toBeNull();
    // Shared lists come only from the server's visibility-checked function.
    expect(h.rpc).toHaveBeenCalledWith('get_explore_lists', expect.objectContaining({ p_mode: 'all' }));
    // The map is kept (hidden), not rebuilt.
    expect(h.mapMounts).toBe(1);
  });

  it('searching a list preset filters both parts', async () => {
    h.saved = [savedEntry({ key: 'w1', name: 'Barolo Ravera' }), savedEntry({ key: 'w2', name: 'Txakoli' })];
    renderExplore('/explore?f=wines');
    await screen.findByText('Txakoli');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Wines' }), { target: { value: 'barolo' } });
    await waitFor(() => expect(screen.queryByText('Txakoli')).toBeNull());
    expect(screen.getByText('Barolo Ravera')).toBeTruthy();
    await waitFor(() => expect(h.rpc).toHaveBeenLastCalledWith('get_explore_lists', expect.objectContaining({ p_query: 'barolo' })));
  });

  it('Concerts with nothing yet: an honest empty state and a manual add - no events API', async () => {
    renderExplore('/explore?f=concerts');
    expect(await screen.findByText('No concerts to explore yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a concert' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-lists?create=concerts'));
    expect(h.invoke).not.toHaveBeenCalled();
    expect(h.pois).not.toHaveBeenCalled();
  });

  it('Add goes to the person\'s own list of that preset when they have one; own lists are read by their own id only', async () => {
    h.ownLists = [{ id: 'books-list', icon: '📚' }];
    renderExplore('/explore?f=books');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a book' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-lists/books-list'));
    expect(h.eqCalls).toContainEqual(['custom_lists', 'user_id', 'me']);
  });
});

describe('CP1 and CP2 stay intact', () => {
  it('no Events chip, and adding never offers a blank list', async () => {
    renderExplore('/explore?c=events&q=jazz');
    expect(screen.queryByRole('tab', { name: /Events/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /All Places/, selected: true })).toBeTruthy();
    const src = readFileSync(join(process.cwd(), 'src/components/explore/ListDiscovery.tsx'), 'utf8');
    expect(src).toContain('/my-lists?create=${preset.key}');
    expect(src).not.toMatch(/blank/i);
  });
});

describe('CP4: quick save from Explore', () => {
  it('a results-list row saves without opening the preview', async () => {
    renderExplore('/explore?f=restaurants');
    fireEvent.click(await screen.findByRole('button', { name: '2 results' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Sip Coffee' }));
    expect(h.quick).toMatchObject({ item: { name: 'Sip Coffee', appleId: 'C1', category: 'Cafe' }, filterId: 'restaurants' });
  });

  it('a search with no match offers to add exactly what was typed, to that preset', async () => {
    h.saved = [savedEntry({ key: 'm1', presetKey: 'movies', listName: 'Movies', name: 'Dune' })];
    renderExplore('/explore?f=movies');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search Movies' }), { target: { value: 'Interstellar' } });
    fireEvent.click(await screen.findByRole('button', { name: /Add “Interstellar”/ }));
    expect(h.quick).toMatchObject({ item: { name: 'Interstellar', presetKey: 'movies', appleId: null }, filterId: 'movies' });
  });

  it('no "Add" for something already in your list; your own item can go to another list', async () => {
    h.saved = [savedEntry({ key: 'm1', presetKey: 'movies', listName: 'Movies', name: 'Dune' })];
    renderExplore('/explore?f=movies');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search Movies' }), { target: { value: 'dune' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Add “dune”/ })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Add Dune to another list' }));
    expect(h.quick).toMatchObject({ item: { name: 'Dune', presetKey: 'movies' }, savedKeys: ['custom:list-1'] });
  });
});

describe('CP4 fix A: a late map-search answer never overwrites the current one', () => {
  it('ignores a search answer that arrives after the chip changed', async () => {
    let answer!: (v: unknown) => void;
    h.searchMap.mockReturnValue(new Promise((r) => { answer = r; }));
    renderExplore('/explore?f=restaurants');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Lisbon' } });
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.click(screen.getByRole('tab', { name: /Coffee Shops/ }));
    await waitFor(() => expect(h.pois).toHaveBeenLastCalledWith(['Cafe'], expect.objectContaining({ lat: 41.9 })));
    await act(async () => answer({ kind: 'area', label: 'Lisbon', region: { lat: 38.72, lng: -9.14, latDelta: 0.1, lngDelta: 0.1 } }));
    expect(h.region?.lat).not.toBe(38.72);
    expect(h.pois).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ lat: 38.72 }));
    expect(screen.queryByText('Lisbon')).toBeNull();
  });

  it('an older search finishing after a newer one is dropped', async () => {
    let first!: (v: unknown) => void;
    h.searchMap
      .mockReturnValueOnce(new Promise((r) => { first = r; }))
      .mockResolvedValueOnce({ kind: 'places', places: [place('C9', 'Blue Bottle', 'Cafe')] });
    renderExplore('/explore?f=coffee_shops');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'ritual' } });
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.change(box, { target: { value: 'blue bottle' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Blue Bottle']));
    await act(async () => first({ kind: 'places', places: [place('K1', 'Ritual Roasters', 'Cafe')] }));
    expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual(['Blue Bottle']);
  });

  it('clearing the search drops an answer still on its way', async () => {
    let answer!: (v: unknown) => void;
    h.searchMap.mockReturnValue(new Promise((r) => { answer = r; }));
    renderExplore('/explore?f=coffee_shops');
    await waitFor(() => expect(h.pois).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ritual' } });
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await act(async () => answer({ kind: 'places', places: [place('K1', 'Ritual Roasters', 'Cafe')] }));
    expect(screen.queryByText('Ritual Roasters')).toBeNull();
  });
});

describe('CP4 fix B: shared content is per viewer and re-checked', () => {
  it('another account never sees the previous account\'s cached shared lists', async () => {
    h.rpc.mockResolvedValue({ data: [communityList({ list_id: 'w-alex', list_name: 'Natural wines' })], error: null });
    const { client, rerender } = renderExplore('/explore?f=wines');
    expect(await screen.findByText('Natural wines')).toBeTruthy();
    const calls = h.rpc.mock.calls.length;
    // Same app, same cache, a different person (what AccountBoundary normally also clears).
    h.userId = 'someone-else';
    h.rpc.mockResolvedValue({ data: [], error: null });
    rerender(tree(client, '/explore?f=wines', 'b'));
    await waitFor(() => expect(h.rpc.mock.calls.length).toBeGreaterThan(calls));
    await waitFor(() => expect(screen.queryByText('Natural wines')).toBeNull());
    expect(client.getQueryCache().findAll({ queryKey: ['explore-community-lists', 'someone-else'] }).length).toBe(1);
  });

  it('a list made private or withdrawn disappears the next time it is shown', async () => {
    h.rpc.mockResolvedValue({ data: [communityList({ list_id: 'w-alex', list_name: 'Natural wines' })], error: null });
    const { client, rerender } = renderExplore('/explore?f=wines');
    expect(await screen.findByText('Natural wines')).toBeTruthy();
    h.rpc.mockResolvedValue({ data: [], error: null });
    rerender(tree(client, '/explore?f=wines', 'again'));
    await waitFor(() => expect(screen.queryByText('Natural wines')).toBeNull());
  });
});

describe('CP25: Explore map usability', () => {
  // A tapped MapFeatureAnnotation: what MapKit gives before Apple identifies the place (no Place ID yet).
  const annotation = (name = 'Gallery Nine') => ({ title: name, kind: 'map-feature-annotation' });
  const tap = (f: Partial<{ name: string; latitude: number; longitude: number; category: string | null }> = {}, a: unknown = annotation(f.name)) => {
    act(() => h.props!.onFeatureSelect!({ appleId: null, name: 'Gallery Nine', latitude: 41.905, longitude: -87.64, category: 'Museum', ...f }, a));
    return a;
  };
  const deferred = () => {
    let resolve!: (v: MapPlace | null) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<MapPlace | null>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  it('the Explore map can be turned, its points of interest tapped, and shows where you are once allowed', async () => {
    renderExplore();
    await screen.findAllByTestId('pin');
    expect(h.props!.rotatable).toBe(true);
    expect(typeof h.props!.onFeatureSelect).toBe('function');
    // Location already allowed (granted) -> the dot shows there; never a prompt.
    expect(h.props!.userLocation).toEqual({ latitude: CHICAGO.lat, longitude: CHICAGO.lng });
    expect(h.requestLocation).not.toHaveBeenCalled();
    // Following the device only while Explore is the screen on show.
    expect(h.liveArgs.at(-1)?.[0]).toBe(true);
  });

  it('no location allowed: no dot; recentering asks, then shows and follows the device', async () => {
    h.granted = null;
    renderExplore();
    await waitFor(() => expect(h.props).toBeTruthy());
    expect(h.props!.userLocation).toBeNull();
    const key = h.liveArgs.at(-1)?.[1];
    h.requestLocation.mockResolvedValueOnce({ coords: { latitude: 47.6, longitude: -122.3 }, wasDenied: false });
    fireEvent.click(screen.getByRole('button', { name: 'Go to my location' }));
    await waitFor(() => expect(h.props!.userLocation).toEqual({ latitude: 47.6, longitude: -122.3 }));
    expect(h.region).toMatchObject({ lat: 47.6, lng: -122.3 });
    expect(h.liveArgs.at(-1)?.[1]).not.toBe(key);
    // Live updates win over the one-off fix.
    h.live = { latitude: 47.61, longitude: -122.31 };
    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(h.props!.userLocation).toEqual({ latitude: 47.61, longitude: -122.31 });
  });

  it('follows the device only while the Explore map itself is on screen, per account', async () => {
    renderExplore();
    await screen.findAllByTestId('pin');
    expect(h.liveArgs.at(-1)).toEqual([true, expect.any(Number), 'me']);
    expect(h.grantedArgs.at(-1)).toEqual([true, 'me']);
    // The results list over the map: not the map, so no watching.
    fireEvent.click(screen.getByRole('button', { name: /results?$/ }));
    expect(h.liveArgs.at(-1)?.[0]).toBe(false);
  });

  it('a chip shown as a list (not a map) does not watch location', async () => {
    renderExplore('/explore?f=movies');
    await waitFor(() => expect(h.liveArgs.length).toBeGreaterThan(0));
    expect(h.liveArgs.at(-1)?.[0]).toBe(false);
  });

  it('permission withdrawn: the dot, the recenter fix and the cached position are all dropped', async () => {
    const { client } = renderExplore();
    await screen.findAllByTestId('pin');
    client.setQueryData(['granted-location', 'me'], CHICAGO);
    expect(h.props!.userLocation).toEqual({ latitude: CHICAGO.lat, longitude: CHICAGO.lng });
    h.liveAllowed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Saved' })); // any re-render
    await waitFor(() => expect(h.props!.userLocation).toBeNull());
    expect(client.getQueryData(['granted-location', 'me'])).toBeNull();
    expect(h.requestLocation).not.toHaveBeenCalled(); // never asks by itself
  });

  it('a tapped point of interest is identified with PlaceLookup.getPlace(annotation) before it can be saved', async () => {
    const d = deferred();
    h.lookup.mockReturnValueOnce(d.promise);
    renderExplore();
    await screen.findAllByTestId('pin');
    const poisBefore = h.pois.mock.calls.length;
    const a = tap();
    const preview = await screen.findByRole('region', { name: 'Gallery Nine preview' });
    // The annotation itself is what is looked up - even though it carries no ID of its own.
    expect(h.lookup).toHaveBeenCalledWith(a);
    expect(within(preview).getByText('Museum · Loading address…')).toBeTruthy();
    // No save while Apple identifies it.
    expect(within(preview).getByTestId('save-pending')).toHaveProperty('disabled', true);
    expect(within(preview).queryByRole('button', { name: 'Add to a list' })).toBeNull();
    await act(async () => d.resolve(place('P9', 'Gallery Nine', 'Museum', 41.905, -87.64)));
    expect(await within(preview).findByText('Museum · Gallery Nine St, Chicago')).toBeTruthy();
    expect(within(preview).getByText('Place details from Apple Maps')).toBeTruthy();
    const add = within(preview).getByRole('button', { name: 'Add to a list' });
    expect(add.textContent).toBe('Add to list');
    fireEvent.click(add);
    // Saved through the same quick-save flow with the authoritative Place ID; category drives the list type.
    expect(h.quick).toMatchObject({ item: { appleId: 'P9', name: 'Gallery Nine', category: 'Museum', presetKey: null }, filterId: 'all', savedKeys: [] });
    expect(h.pois.mock.calls.length).toBe(poisBefore);
  });

  it('a point of interest outside the current chip saves from its own category; one already saved says where', async () => {
    h.saved = [savedEntry({ key: 'g', source: 'list', listId: 'l9', listName: 'Weekend', presetKey: 'things_to_do', name: 'Gallery Nine', appleId: 'P9', latitude: null, longitude: null })];
    h.lookup.mockResolvedValueOnce(place('P9', 'Gallery Nine', 'Museum', 41.905, -87.64));
    renderExplore('/explore?f=coffee_shops');
    await screen.findAllByTestId('pin');
    tap();
    const preview = await screen.findByRole('region', { name: 'Gallery Nine preview' });
    expect(await within(preview).findByText(/Saved in Weekend/)).toBeTruthy();
    fireEvent.click(await within(preview).findByRole('button', { name: 'Add to another list' }));
    expect(h.quick).toMatchObject({ item: { appleId: 'P9' }, filterId: 'all', savedKeys: ['custom:l9'] });
    expect(screen.getByTestId('where').textContent).toBe('/explore?f=coffee_shops');
  });

  it('once identified, a place that is already a pin (result or saved marker) opens that pin, not a duplicate', async () => {
    // Apple's answer for the tap carries a different address than the pin: the pin's own preview must win.
    h.lookup.mockResolvedValueOnce({ ...place('R1', 'Osteria Lumen', 'Restaurant'), address: 'From the tapped feature' });
    renderExplore('/explore?f=restaurants');
    await screen.findAllByTestId('pin');
    tap({ name: 'Osteria Lumen', category: 'Restaurant', latitude: 41.9, longitude: -87.63 });
    const preview = await screen.findByRole('region', { name: 'Osteria Lumen preview' });
    expect(await within(preview).findByText(/Restaurant · Osteria Lumen St, Chicago/)).toBeTruthy();
    expect(within(preview).queryByText(/From the tapped feature/)).toBeNull();
    expect(within(preview).queryByTestId('save-pending')).toBeNull();
    expect(screen.getAllByRole('region', { name: /preview/ })).toHaveLength(1);
  });

  it('an annotation with no ID of its own is still looked up; only a failed lookup stops saving, with Try again', async () => {
    h.lookup.mockResolvedValueOnce(null);
    renderExplore();
    await screen.findAllByTestId('pin');
    tap({ name: 'Corner Spot', category: 'Restaurant' });
    let preview = await screen.findByRole('region', { name: 'Corner Spot preview' });
    expect(h.lookup).toHaveBeenCalledTimes(1);
    expect(await within(preview).findByTestId('save-note')).toBeTruthy();
    await waitFor(() => expect(within(preview).getByTestId('save-note').textContent).toMatch(/couldn't identify this place/));
    expect(within(preview).queryByRole('button', { name: /Add to/ })).toBeNull();
    // Try again succeeds.
    h.lookup.mockResolvedValueOnce(place('C5', 'Corner Spot', 'Restaurant', 41.905, -87.64));
    fireEvent.click(within(preview).getByTestId('feature-retry'));
    expect(await within(preview).findByRole('button', { name: 'Add to a list' })).toBeTruthy();
    // A lookup that throws is a failure too, never a crash.
    h.lookup.mockRejectedValueOnce(new Error('network'));
    tap({ name: 'Cash Point', category: 'ATM' });
    preview = await screen.findByRole('region', { name: 'Cash Point preview' });
    await waitFor(() => expect(within(preview).getByTestId('save-note').textContent).toMatch(/couldn't identify/));
    // Identified, but a kind lists don't cover: shown, not saved.
    h.lookup.mockResolvedValueOnce(place('A7', 'Cash Point', 'ATM'));
    fireEvent.click(within(preview).getByTestId('feature-retry'));
    await waitFor(() => expect(within(preview).getByTestId('save-note').textContent).toMatch(/don't include this kind of place/));
    expect(within(preview).queryByRole('button', { name: /Add to/ })).toBeNull();
  });

  it('rapid taps: only the latest tap’s answer is shown, whatever order the answers arrive in', async () => {
    const first = deferred();
    const second = deferred();
    h.lookup.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderExplore();
    await screen.findAllByTestId('pin');
    tap({ name: 'First Cafe', category: 'Cafe' });
    tap({ name: 'Second Cafe', category: 'Cafe' });
    const preview = await screen.findByRole('region', { name: 'Second Cafe preview' });
    await act(async () => second.resolve(place('S2', 'Second Cafe', 'Cafe', 41.905, -87.64)));
    await act(async () => first.resolve(place('F1', 'First Cafe', 'Cafe', 41.905, -87.64)));
    expect(screen.queryByRole('region', { name: 'First Cafe preview' })).toBeNull();
    fireEvent.click(await within(preview).findByRole('button', { name: 'Add to a list' }));
    expect(h.quick).toMatchObject({ item: { appleId: 'S2', name: 'Second Cafe' } });
  });

  it('deselecting, closing or leaving drops a lookup still on its way', async () => {
    const d = deferred();
    h.lookup.mockReturnValueOnce(d.promise);
    renderExplore();
    await screen.findAllByTestId('pin');
    const a = tap();
    await screen.findByRole('region', { name: 'Gallery Nine preview' });
    // MapKit deselects some other annotation: ignored.
    act(() => h.props!.onFeatureDeselect!({ title: 'Other' }));
    expect(screen.getByRole('region', { name: 'Gallery Nine preview' })).toBeTruthy();
    // It deselects this one: gone, and the late answer doesn't bring it back.
    act(() => h.props!.onFeatureDeselect!(a));
    expect(screen.queryByRole('region', { name: 'Gallery Nine preview' })).toBeNull();
    await act(async () => d.resolve(place('P9', 'Gallery Nine', 'Museum', 41.905, -87.64)));
    expect(screen.queryByRole('region', { name: 'Gallery Nine preview' })).toBeNull();
  });

  it('closing the preview also clears the map selection; changing chip closes a tapped place', async () => {
    renderExplore();
    await screen.findAllByTestId('pin');
    tap();
    const preview = await screen.findByRole('region', { name: 'Gallery Nine preview' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('region', { name: 'Gallery Nine preview' })).toBeNull();
    expect(h.clearSelection).toHaveBeenCalled();
    tap();
    await screen.findByRole('region', { name: 'Gallery Nine preview' });
    fireEvent.click(screen.getByRole('tab', { name: /Restaurants/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Gallery Nine preview' })).toBeNull());
  });

  it('Search this area still appears after moving the map and searches only when tapped', async () => {
    renderExplore();
    await screen.findAllByTestId('pin');
    const calls = h.pois.mock.calls.length;
    act(() => {
      h.region = { lat: 41.95, lng: -87.7, latDelta: 0.04, lngDelta: 0.04 };
      h.props!.onViewportChange!({ center: { lat: 41.95, lng: -87.7 }, northEast: { lat: 41.97, lng: -87.68 } });
    });
    expect(h.pois.mock.calls.length).toBe(calls);
    tap();
    fireEvent.click(await screen.findByRole('button', { name: 'Search this area' }));
    await waitFor(() => expect(h.pois.mock.calls.length).toBe(calls + 1));
    expect(screen.queryByRole('region', { name: 'Gallery Nine preview' })).toBeNull();
  });
});
