/**
 * CP15 Afiyeat Picks fixes (client side): place details cached per viewer; offline is told apart from
 * "details unavailable" (and doesn't promise saving); publishing refreshes personal statistics too;
 * Explore's empty state doesn't say "nothing" when Picks are shown above it; a refused visibility change
 * on an official list says why. (Server-side draft ownership and list privacy: officialCollections.db.test.ts.)
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn(), resolve: vi.fn(), uid: 'me' }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: h.uid }, loading: false }) }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/maps/CompactPlaceMap', () => ({ CompactPlaceMap: () => <div data-testid="compact-place-map" /> }));
vi.mock('@/lib/appleMaps', async (orig) => ({ ...(await orig<typeof import('@/lib/appleMaps')>()), resolveApplePlaces: h.resolve }));
vi.mock('@/lib/communityLists', async (orig) => ({ ...(await orig<typeof import('@/lib/communityLists')>()), fetchCommunityLists: async () => ({ lists: [] }) }));
vi.mock('@/integrations/supabase/client', () => {
  const q: Record<string, unknown> = {};
  q.select = () => q; q.eq = () => q;
  q.order = async () => ({ data: [], error: null });
  q.single = async () => ({ data: null, error: new Error('missing') });
  return { supabase: { rpc: h.rpc, from: () => q } };
});

import { OfficialCollectionPage } from '@/pages/AfiyeatPicks';
import { OfficialCollectionAdminCard } from '@/components/picks/OfficialCollectionAdminCard';
import { ListDiscovery } from '@/components/explore/ListDiscovery';
import { EXPLORE_FILTERS } from '@/lib/exploreFilters';
import { officialPrivacyMessage } from '@/lib/officialCollections';
import { achievementsKey } from '@/hooks/useAchievements';

const COFFEE = {
  list_id: 'c1', title: 'Chicago - Coffee Shops to Explore', description: 'Curated by Afiyeat.', preset_key: 'coffee_shops', city: 'Chicago', cover: 'sunrise', status: 'published',
  items: [{ id: 'i1', name: 'Bean There', note: 'Bright and quiet.', apple_place_id: 'APPLE1', address: null, latitude: null, longitude: null }],
};
const MOVIES_PICK = { list_id: 'm1', title: 'Essential Movies', description: 'Curated.', preset_key: 'movies', city: null, cover: 'ink', item_count: 3, status: 'published', sort_order: 0 };

let client: QueryClient;
const wrap = (ui: React.ReactNode, path = '/') => render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/picks/:listId" element={<OfficialCollectionPage />} /><Route path="*" element={ui} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  h.uid = 'me';
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'get_official_collection') return { data: COFFEE, error: null };
    if (fn === 'get_official_collections') return { data: args.p_preset === 'movies' ? [MOVIES_PICK] : [], error: null };
    return { data: null, error: null };
  });
  h.resolve.mockResolvedValue({ APPLE1: { id: 'APPLE1', name: 'Bean There', address: '1 Apple St', latitude: 41.9, longitude: -87.6 } });
});
afterEach(() => { vi.unstubAllGlobals(); Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); });

describe('place details', () => {
  it('are cached per viewer', async () => {
    wrap(null, '/picks/c1');
    const row = await screen.findByTestId('official-item');
    fireEvent.click(within(row).getByRole('button', { name: /^Bean There/ }));
    await within(row).findByTestId('compact-place-map');
    const keys = client.getQueryCache().getAll().map((q) => q.queryKey).filter((k) => k[0] === 'official-item-place');
    expect(keys).toEqual([['official-item-place', 'me', 'APPLE1']]);
  });

  it('offline: says so, and doesn\'t suggest saving will work', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    h.resolve.mockResolvedValue({});
    wrap(null, '/picks/c1');
    const row = await screen.findByTestId('official-item');
    fireEvent.click(within(row).getByRole('button', { name: /^Bean There/ }));
    expect((await within(row).findByTestId('place-details-offline')).textContent).toMatch(/offline\. Place details and saving need a connection/);
    expect(within(row).queryByTestId('place-details-unavailable')).toBeNull();
  });
});

describe('admin', () => {
  it('publishing refreshes the curator\'s own statistics too (their list stops/starts counting)', async () => {
    h.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'has_role') return { data: true, error: null };
      if (fn === 'get_official_collections') return { data: [{ ...MOVIES_PICK, list_id: 'l1', status: 'draft' }], error: null };
      return { data: null, error: null };
    });
    client.setQueryData(achievementsKey('me'), { restaurants: [], lists: [], statuses: [], items: [], values: {}, restaurantValues: {} });
    wrap(<OfficialCollectionAdminCard list={{ id: 'l1', name: 'Movies', icon: '🎬' }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(client.getQueryState(achievementsKey('me'))?.isInvalidated).toBe(true));
  });

  it('a refused visibility change on an official list explains itself', () => {
    expect(officialPrivacyMessage({ message: 'This list is an Afiyeat Picks collection and stays private. Remove the official designation first.' }))
      .toBe('This list is an Afiyeat Picks collection, so it stays private. Remove the official designation first.');
    expect(officialPrivacyMessage({ message: 'timeout' })).toBeNull();
  });
});

describe('Explore empty state', () => {
  const movies = EXPLORE_FILTERS.find((f) => f.preset?.key === 'movies')!;
  it('with Picks shown above, it doesn\'t claim there\'s nothing to explore', async () => {
    wrap(<ListDiscovery filter={movies} query="" saved={[]} savedLoading={false} />);
    expect(await screen.findByText('Essential Movies')).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    expect(await screen.findByText('Nothing else to explore yet')).toBeTruthy();
    expect(screen.queryByText(/No movies to explore yet/)).toBeNull();
  });
  it('without Picks, the original message', async () => {
    h.rpc.mockImplementation(async () => ({ data: [], error: null }));
    wrap(<ListDiscovery filter={movies} query="" saved={[]} savedLoading={false} />);
    expect(await screen.findByText('No movies to explore yet')).toBeTruthy();
  });
});
