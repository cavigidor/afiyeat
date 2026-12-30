/**
 * CP11 Afiyeat Picks, app side: discovery surfaces (Lists -> Discover, Explore pill, list presets),
 * the official label, preset filters, the collection page, Universal Quick Save into existing and new
 * compatible lists (always as something to try), Apple Maps fallback, admin-only controls, and that the
 * demo collections live only in the demo build.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomList } from '@/components/lists/CreateListDialog';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  resolve: vi.fn(),
  dests: { custom: [] as unknown[], shared: [] as unknown[] },
  statuses: {} as Record<string, { id: string; name: string }[]>,
  lists: {} as Record<string, unknown>,
  saveRestaurant: vi.fn(),
  saveCustom: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, loading: false }) }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/maps/CompactPlaceMap', () => ({
  CompactPlaceMap: (p: { latitude: number | null; name: string }) => (p.latitude == null ? null : <div data-testid="compact-place-map">{p.name}</div>),
}));
vi.mock('@/lib/appleMaps', async (orig) => ({ ...(await orig<typeof import('@/lib/appleMaps')>()), resolveApplePlaces: h.resolve }));
vi.mock('@/lib/addDestinations', async (orig) => ({
  ...(await orig<typeof import('@/lib/addDestinations')>()),
  fetchAddDestinations: async () => h.dests,
  fetchListStatuses: async (id: string) => h.statuses[id] ?? [],
  readRecentDestinations: () => [],
  rememberDestination: vi.fn(),
}));
vi.mock('@/lib/listItemSave', () => ({ saveRestaurant: h.saveRestaurant, saveCustomListItem: h.saveCustom, saveSharedListItem: vi.fn() }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: h.create }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: h.rpc,
    from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ eq: () => ({ single: async () => ({ data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') }) }) }) }) }),
  },
}));

import { AfiyeatPicksForPreset, AfiyeatPicksPill, AfiyeatPicksSection } from '@/components/picks/OfficialCollections';
import { OfficialCollectionAdminCard } from '@/components/picks/OfficialCollectionAdminCard';
import { AfiyeatPicksPage, OfficialCollectionPage } from '@/pages/AfiyeatPicks';
import { fetchOfficialCollections, quickSaveItemFrom } from '@/lib/officialCollections';
import { defaultStatusId, presetByKey } from '@/lib/quickSave';

const summary = (list_id: string, preset_key: string, title: string) => ({
  list_id, title, description: 'Curated by Afiyeat.', preset_key, city: 'Chicago', cover: 'sunrise', item_count: 2, status: 'published', sort_order: 0,
});
const COLLECTIONS = [
  summary('c1', 'coffee_shops', 'Chicago - Coffee Shops to Explore'),
  summary('c2', 'things_to_do', 'Chicago - Things to Do'),
  summary('c3', 'movies', 'Essential Movies'),
];
const COFFEE = {
  ...COLLECTIONS[0],
  items: [
    { id: 'i1', name: 'Bean There', note: 'Bright and quiet.', apple_place_id: 'APPLE1', address: null, latitude: null, longitude: null },
    { id: 'i2', name: 'Corner Roast', note: null, apple_place_id: null, address: '22 W Typed Ave', latitude: 41.8, longitude: -87.7 },
  ],
};
const list = (id: string, name: string, icon: string): CustomList => ({
  id, name, icon, color: '#000', show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10',
  show_notes: true, show_photos: true, status_todo_label: '', status_done_label: '',
});

let client: QueryClient;
const wrap = (ui: React.ReactNode, path = '/') =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/picks/:listId" element={<OfficialCollectionPage />} />
          <Route path="/picks" element={<AfiyeatPicksPage />} />
          <Route path="*" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.dests = { custom: [], shared: [] };
  h.statuses = {};
  h.lists = {};
  h.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'get_official_collections') return { data: COLLECTIONS.filter((c) => !args.p_preset || c.preset_key === args.p_preset), error: null };
    if (fn === 'get_official_collection') return { data: args.p_list_id === 'c1' ? COFFEE : null, error: null };
    if (fn === 'has_role') return { data: false, error: null };
    return { data: null, error: null };
  });
  h.resolve.mockResolvedValue({ APPLE1: { id: 'APPLE1', name: 'Bean There', address: '1 Apple St, Chicago', latitude: 41.9, longitude: -87.6, category: 'Cafe', countryCode: 'US' } });
  h.saveCustom.mockResolvedValue({ status: 'saved', id: 'item-1', photos: { uploaded: 0, failed: 0 } });
});

describe('discovery surfaces', () => {
  it('Lists -> Discover: Afiyeat Picks with the Official label, set apart, filterable by preset', async () => {
    wrap(<AfiyeatPicksSection />);
    const section = await screen.findByTestId('afiyeat-picks');
    expect(within(section).getByRole('heading', { name: 'Afiyeat Picks' })).toBeTruthy();
    expect(within(section).getAllByTestId('official-badge').length).toBeGreaterThan(1);
    expect(within(section).getByText(/chosen by the Afiyeat team/)).toBeTruthy();
    fireEvent.click(within(section).getByRole('tab', { name: /Movies/ }));
    expect(within(section).getByText('Essential Movies')).toBeTruthy();
    expect(within(section).queryByText('Chicago - Coffee Shops to Explore')).toBeNull();
    fireEvent.click(within(section).getByRole('tab', { name: /Coffee Shops/ }));
    expect(within(section).getByText('Chicago - Coffee Shops to Explore')).toBeTruthy();
  });

  it('shows nothing at all when there are no collections (or the backend has none yet)', async () => {
    h.rpc.mockImplementation(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }));
    const { container } = wrap(<AfiyeatPicksSection />);
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    expect(await fetchOfficialCollections()).toEqual([]);
  });

  it('Explore: a compact pill that opens the current chip\'s picks', async () => {
    wrap(<AfiyeatPicksPill preset="things_to_do" />);
    const pill = await screen.findByTestId('afiyeat-picks-pill');
    expect(pill.getAttribute('aria-label')).toBe('Afiyeat Picks for Things to Do');
    fireEvent.click(pill);
    expect(await screen.findByRole('heading', { name: 'Afiyeat Picks' })).toBeTruthy();
    expect(await screen.findByText('Chicago - Things to Do')).toBeTruthy();
    expect(screen.queryByText('Essential Movies')).toBeNull();
  });

  it('Explore -> Movies (a list preset): only movie collections', async () => {
    wrap(<AfiyeatPicksForPreset preset="movies" />);
    expect(await screen.findByText('Essential Movies')).toBeTruthy();
    expect(screen.queryByText('Chicago - Coffee Shops to Explore')).toBeNull();
    expect(h.rpc).toHaveBeenCalledWith('get_official_collections', { p_preset: 'movies' });
  });

  it('/picks?preset=books with none: says so', async () => {
    wrap(null, '/picks?preset=books');
    expect(await screen.findByText(/No Afiyeat Picks for Books yet/)).toBeTruthy();
  });
});

describe('a collection', () => {
  it('shows its name, the Official designation, description, preset and items', async () => {
    wrap(null, '/picks/c1');
    expect(await screen.findByRole('heading', { name: 'Chicago - Coffee Shops to Explore' })).toBeTruthy();
    expect(screen.getByTestId('official-badge')).toBeTruthy();
    expect(screen.getByText('Curated by Afiyeat.')).toBeTruthy();
    expect(screen.getByText(/Afiyeat Picks · ☕ Coffee Shops · Chicago/)).toBeTruthy();
    expect(screen.getAllByTestId('official-item')).toHaveLength(2);
    expect(screen.getByText('Bright and quiet.')).toBeTruthy();
  });

  it('an unpublished or unknown collection is simply not available', async () => {
    wrap(null, '/picks/secret-draft');
    expect(await screen.findByText("This collection isn't available")).toBeTruthy();
  });

  it('Apple details are looked up only when a place is opened, and shown with an Apple map', async () => {
    wrap(null, '/picks/c1');
    const row = (await screen.findAllByTestId('official-item'))[0];
    expect(h.resolve).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole('button', { name: /^Bean There/ }));
    expect(await within(row).findByText('1 Apple St, Chicago')).toBeTruthy();
    expect(within(row).getByTestId('compact-place-map')).toBeTruthy();
    expect(h.resolve).toHaveBeenCalledWith(['APPLE1']);
  });

  it('place details unavailable: says so, and the item can still be saved', async () => {
    h.resolve.mockResolvedValue({});
    wrap(null, '/picks/c1');
    const row = (await screen.findAllByTestId('official-item'))[0];
    fireEvent.click(within(row).getByRole('button', { name: /^Bean There/ }));
    expect(await within(row).findByTestId('place-details-unavailable')).toBeTruthy();
    expect(within(row).queryByTestId('compact-place-map')).toBeNull();
    expect(within(row).getByRole('button', { name: 'Save Bean There to my lists' })).toBeTruthy();
  });
});

describe('Universal Quick Save', () => {
  it('hands over the name and Apple ID only, in the collection\'s preset', () => {
    expect(quickSaveItemFrom(COFFEE.items[0], 'coffee_shops')).toEqual({ name: 'Bean There', appleId: 'APPLE1', address: null, latitude: null, longitude: null, category: null, presetKey: 'coffee_shops' });
    // An editor-typed location (no Apple ID) is not Apple data and travels with it.
    expect(quickSaveItemFrom(COFFEE.items[1], 'coffee_shops')).toMatchObject({ address: '22 W Typed Ave', latitude: 41.8 });
  });

  it('saves into an existing compatible list as something to try, never as visited', async () => {
    const cafes = list('cafes', 'Coffee Shops', '☕');
    h.dests = { custom: [{ kind: 'custom', key: 'custom:cafes', label: 'Coffee Shops', icon: '☕', list: cafes }], shared: [] };
    h.statuses = { cafes: [{ id: 'been', name: 'Been There' }, { id: 'want', name: 'Want to Go' }] };
    wrap(null, '/picks/c1');
    const row = (await screen.findAllByTestId('official-item'))[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Save Bean There to my lists' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Coffee Shops' }));
    await waitFor(() => expect(h.saveCustom).toHaveBeenCalled());
    const [, dest, basics, opts] = h.saveCustom.mock.calls[0];
    expect(dest).toMatchObject({ id: 'cafes' });
    expect(basics).toMatchObject({ name: 'Bean There' });
    expect(JSON.stringify(basics)).not.toMatch(/rating|Bright and quiet/);
    expect(opts).toMatchObject({ statusId: 'want' });
  });

  it('with no compatible list, creates one from the preset and saves into its wishlist status', async () => {
    h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
      h.lists[o.id] = list(o.id, name, '☕');
      h.statuses[o.id] = [{ id: `${o.id}-want`, name: 'Want to Go' }, { id: `${o.id}-been`, name: 'Been There' }];
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
    wrap(null, '/picks/c1');
    const row = (await screen.findAllByTestId('official-item'))[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Save Bean There to my lists' }));
    fireEvent.click(await screen.findByRole('button', { name: /Create Coffee Shops & Save/ }));
    await waitFor(() => expect(h.saveCustom).toHaveBeenCalled());
    expect(h.create.mock.calls[0][1]).toMatchObject({ key: 'coffee_shops' });
    const [, , , opts] = h.saveCustom.mock.calls[0];
    expect(opts.statusId).toMatch(/-want$/);
  });

  it('the default status is never a done one, for every preset with collections', () => {
    for (const key of ['coffee_shops', 'things_to_do', 'restaurants', 'movies', 'books']) {
      const done = [{ id: 'done', name: key === 'movies' ? 'Watched' : key === 'books' ? 'Read' : 'Been There' }];
      expect(defaultStatusId(done, presetByKey(key))).not.toBe('done');
    }
  });
});

describe('admin controls', () => {
  it('render nothing for an ordinary account (the server is asked, not user metadata)', async () => {
    const { container } = wrap(<OfficialCollectionAdminCard list={{ id: 'l1', name: 'Coffee picks', icon: '☕' }} />);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('has_role', { check_role: 'admin' }));
    expect(container.textContent).toBe('');
  });

  it('show for an admin, with publish controls', async () => {
    h.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'has_role') return { data: true, error: null };
      if (fn === 'get_official_collections') return { data: [{ ...COLLECTIONS[0], list_id: 'l1', status: 'draft' }], error: null };
      return { data: null, error: null };
    });
    wrap(<OfficialCollectionAdminCard list={{ id: 'l1', name: 'Coffee picks', icon: '☕' }} />);
    expect(await screen.findByTestId('official-admin')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_official_collection_status', { p_list_id: 'l1', p_status: 'published' }));
  });
});

describe('demo collections never reach the production app', () => {
  it('only the demo client imports them; nothing else under src/ imports from src/demo', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f)) files.push(p);
      }
    };
    walk('src');
    const offenders = files.filter((f) => !f.startsWith(join('src', 'demo')) && /from ['"](@\/demo|\.\.?\/(\.\.\/)*demo)\//.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
    // The demo client is swapped in only by the demo build (vite.config.ts, mode "demo").
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/mode === "demo"[\s\S]*demoClient\.ts/);
  });
});
