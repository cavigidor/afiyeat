/**
 * CP17 guest browsing, app side: where signed-out people land, what guest screens read (guest_* only),
 * the account prompt, returning to the same content after signing in, reopening Quick Save (never saving
 * automatically), cancelling, stale intents, cache separation on account changes, the owner/admin switches
 * and the "not available yet" fallback while the database proposal isn't applied.
 */
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: { user: null as { id: string } | null, loading: false },
  native: false,
  rpc: vi.fn(),
  from: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn(), warning: vi.fn() }),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/lib/native', async (orig) => ({ ...(await orig<typeof import('@/lib/native')>()), isNative: () => h.native }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
vi.mock('@/components/explore/QuickSaveSheet', () => ({
  QuickSaveSheet: ({ item }: { item: { name: string } | null }) => (item ? <div data-testid="quick-save">{item.name}</div> : null),
}));
vi.mock('@/pages/PublicProfile', () => ({ default: () => <div data-testid="member-profile" /> }));
vi.mock('@/pages/PublicListDetail', () => ({ default: () => <div data-testid="existing-preview" /> }));

import Index from '@/pages/Index';
import { AfiyeatPicksPage, OfficialCollectionPage } from '@/pages/AfiyeatPicks';
import { GuestListPage, GuestPeoplePage, GuestProfilePage } from '@/pages/Guest';
import { GuestIntentJanitor } from '@/components/guest/GuestIntentJanitor';
import { GuestProfileSetting, GuestListSetting } from '@/components/guest/GuestVisibilitySettings';
import { AccountBoundary } from '@/components/layout/AccountBoundary';
import {
  clearGuestIntent,
  GUEST_INTENT_TTL_MS,
  readGuestIntent,
  rememberGuestIntent,
} from '@/lib/guest';
import { peekReturnTo, postAuthDestination } from '@/lib/passport';

const ok = (data: unknown) => Promise.resolve({ data, error: null });
const missing = () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.guest_collections' } });

const GUEST_COLLECTIONS = [
  { list_id: 'c1', title: 'Chicago - Coffee', description: 'Curated by Afiyeat.', preset_key: 'coffee_shops', city: 'Chicago', cover: 'sunrise', item_count: 2 },
];
const GUEST_COFFEE = { ...GUEST_COLLECTIONS[0], source_label: 'Afiyeat Picks', items: [{ id: 'i1', name: 'Bean There', note: 'Bright and quiet.' }, { id: 'i2', name: 'Corner Roast', note: null }] };
const MEMBER_COFFEE = {
  ...GUEST_COLLECTIONS[0], status: 'published',
  items: [{ id: 'i1', name: 'Bean There', note: 'Bright and quiet.', apple_place_id: 'APPLE1', address: null, latitude: null, longitude: null }],
};

let client: QueryClient;
function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; }
const tree = (ui: React.ReactNode, path: string, routes?: React.ReactNode) => (
  <HelmetProvider>
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {routes ?? <Route path="*" element={ui} />}
          <Route path="/auth" element={<Where />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  </HelmetProvider>
);
const wrap = (ui: React.ReactNode, path: string, routes?: React.ReactNode) => render(tree(ui, path, routes));

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.auth = { user: null, loading: false };
  h.native = false;
  h.rpc.mockReset();
  h.from.mockReset();
  h.from.mockImplementation(() => { throw new Error('guest screens must not read tables'); });
  Object.values(h.toast).forEach((f) => typeof f === 'function' && 'mockReset' in f && (f as ReturnType<typeof vi.fn>).mockReset());
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('where people without an account land', () => {
  it('iOS: signed out opens Afiyeat Picks; signed in still opens Explore', () => {
    h.native = true;
    const r = wrap(<Index />, '/', <><Route path="/" element={<Index />} /><Route path="/picks" element={<div>picks</div>} /><Route path="/explore" element={<div>explore</div>} /></>);
    expect(screen.getAllByTestId('where').at(-1)!.textContent).toBe('/picks');
    r.unmount();
    h.auth = { user: { id: 'me' }, loading: false };
    wrap(<Index />, '/', <><Route path="/" element={<Index />} /><Route path="/picks" element={<div>picks</div>} /><Route path="/explore" element={<div>explore</div>} /></>);
    expect(screen.getAllByTestId('where').at(-1)!.textContent).toBe('/explore');
  });

  it('web: the homepage (CP19) leads to Afiyeat Picks', async () => {
    h.rpc.mockImplementation(() => ok([]));
    wrap(<Index />, '/', <><Route path="/" element={<Index />} /><Route path="/picks" element={<div>picks</div>} /></>);
    fireEvent.click(screen.getByRole('link', { name: 'Start exploring' }));
    expect(screen.getAllByTestId('where').at(-1)!.textContent).toBe('/picks');
  });

  it('the Auth screen offers Continue browsing, which forgets the action and returns where they were', () => {
    const src = readFileSync('src/pages/Auth.tsx', 'utf8');
    expect(src).toMatch(/Continue browsing/);
    expect(src).toMatch(/const continueBrowsing = \(\) => \{\s*clearGuestIntent\(\);\s*const back = peekReturnTo\(\);\s*clearReturnTo\(\);/);
  });
});

describe('Afiyeat Picks without an account', () => {
  it('reads only the guest collection readers (never the member readers or tables) and offers find people, sign in and join', async () => {
    h.rpc.mockImplementation((fn: string) => (fn === 'guest_collections' ? ok(GUEST_COLLECTIONS)
      : fn === 'guest_collection_presets' ? ok([{ preset_key: 'coffee_shops', collection_count: 1 }]) : Promise.reject(new Error(`unexpected ${fn}`))));
    wrap(<AfiyeatPicksPage />, '/picks');
    expect(await screen.findByText('Chicago - Coffee')).toBeTruthy();
    expect([...new Set(h.rpc.mock.calls.map((c) => c[0]))].sort()).toEqual(['guest_collection_presets', 'guest_collections']);
    expect(screen.getByRole('searchbox', { name: 'Find people' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Report a concern' }).getAttribute('href')).toBe('/support');
  });

  it('CP17.1: 70 collections - chips for every preset, filtering and paging on the server, 20 at a time', async () => {
    const PRESETS = ['restaurants', 'drinks', 'coffee_beans', 'movies', 'stores', 'travel', 'coffee_shops', 'shows', 'books', 'concerts', 'wines', 'beers', 'bars_nightlife', 'things_to_do'];
    const all = Array.from({ length: 70 }, (_, i) => ({ ...GUEST_COLLECTIONS[0], list_id: `c${i}`, title: `Pick ${String(i).padStart(2, '0')}`, preset_key: PRESETS[i % 14] }));
    h.rpc.mockImplementation((fn: string, a: Record<string, unknown>) => {
      if (fn === 'guest_collection_presets') return ok(PRESETS.map((k) => ({ preset_key: k, collection_count: 5 })));
      if (fn !== 'guest_collections') return Promise.reject(new Error(fn));
      const rows = all.filter((c) => !a.p_preset || c.preset_key === a.p_preset);
      expect(a.p_limit).toBe(20);
      return ok(rows.slice(a.p_offset as number, (a.p_offset as number) + (a.p_limit as number)));
    });
    wrap(<AfiyeatPicksPage />, '/picks');
    expect(await screen.findByText('Pick 00')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(15); // All + 14 presets, whatever page is loaded
    expect(screen.queryByText('Pick 20')).toBeNull();
    for (let page = 1; page <= 3; page++) {
      fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
      expect(await screen.findByText(`Pick ${String(page * 20).padStart(2, '0')}`)).toBeTruthy();
    }
    expect(screen.getByText('Pick 69')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull());
    // A preset at the end of the list: asked for by the server, not filtered from the loaded page.
    fireEvent.click(screen.getByRole('tab', { name: /Things to Do/ }));
    expect(await screen.findByText('Pick 69')).toBeTruthy();
    expect(h.rpc.mock.calls.some(([fn, a]) => fn === 'guest_collections' && a.p_preset === 'things_to_do' && a.p_offset === 0)).toBe(true);
    await waitFor(() => expect(screen.queryByText('Pick 00')).toBeNull());
  });

  it('says so plainly while the server doesn\'t offer guest browsing yet (proposal not applied)', async () => {
    h.rpc.mockImplementation(missing);
    wrap(<AfiyeatPicksPage />, '/picks');
    expect(await screen.findByTestId('guest-unavailable')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Sign in' }).length).toBeGreaterThan(0);
  });

  it('a collection shows names and editorial notes; Save asks for an account and remembers the item', async () => {
    h.rpc.mockImplementation((fn: string, a: Record<string, unknown>) => (fn === 'guest_collection' && a.p_list_id === 'c1' ? ok(GUEST_COFFEE) : Promise.reject(new Error(fn))));
    wrap(null, '/picks/c1', <Route path="/picks/:listId" element={<OfficialCollectionPage />} />);
    expect(await screen.findByText('Bean There')).toBeTruthy();
    expect(screen.getByText('Bright and quiet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save Bean There to my lists' }));
    expect(await screen.findByText('Create an account to save this to your lists.')).toBeTruthy();
    expect(screen.queryByTestId('quick-save')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getAllByTestId('where').at(-1)!.textContent).toBe('/auth?mode=signup');
    expect(readGuestIntent()).toMatchObject({ kind: 'save', collectionId: 'c1', itemId: 'i1', returnTo: '/picks/c1' });
    expect(postAuthDestination()).toBe('/picks/c1'); // where sign-in sends them back
  });

  it('Continue browsing in the prompt closes it and remembers nothing', async () => {
    h.rpc.mockImplementation(() => ok(GUEST_COFFEE));
    wrap(null, '/picks/c1', <Route path="/picks/:listId" element={<OfficialCollectionPage />} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save Bean There to my lists' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue browsing' }));
    await waitFor(() => expect(screen.queryByTestId('guest-auth-prompt')).toBeNull());
    expect(readGuestIntent()).toBeNull();
    expect(screen.getAllByTestId('where').at(-1)!.textContent).toBe('/picks/c1');
  });
});

describe('after signing in', () => {
  it('reopens Quick Save for the item once the collection is re-read with the account - and saves nothing by itself', async () => {
    rememberGuestIntent({ kind: 'save', collectionId: 'c1', itemId: 'i1', returnTo: '/picks/c1' });
    h.auth = { user: { id: 'me' }, loading: false };
    h.rpc.mockImplementation((fn: string) => (fn === 'get_official_collection' ? ok(MEMBER_COFFEE) : Promise.reject(new Error(fn))));
    wrap(null, '/picks/c1', <Route path="/picks/:listId" element={<OfficialCollectionPage />} />);
    expect((await screen.findByTestId('quick-save')).textContent).toBe('Bean There');
    expect(readGuestIntent()).toBeNull();
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(['get_official_collection']); // no save call
  });

  it('if the item is gone (or access changed), says so and forgets it', async () => {
    rememberGuestIntent({ kind: 'save', collectionId: 'c1', itemId: 'i9', returnTo: '/picks/c1' });
    h.auth = { user: { id: 'me' }, loading: false };
    h.rpc.mockImplementation(() => ok(MEMBER_COFFEE));
    wrap(null, '/picks/c1', <Route path="/picks/:listId" element={<OfficialCollectionPage />} />);
    await waitFor(() => expect(h.toast.message).toHaveBeenCalledWith('That item isn’t in this collection any more.'));
    expect(screen.queryByTestId('quick-save')).toBeNull();
    expect(readGuestIntent()).toBeNull();
  });

  it('a pending Save for another collection doesn\'t open here', async () => {
    rememberGuestIntent({ kind: 'save', collectionId: 'c2', itemId: 'i1', returnTo: '/picks/c2' });
    h.auth = { user: { id: 'me' }, loading: false };
    h.rpc.mockImplementation(() => ok(MEMBER_COFFEE));
    wrap(null, '/picks/c1', <Route path="/picks/:listId" element={<OfficialCollectionPage />} />);
    expect(await screen.findByText('Bean There')).toBeTruthy();
    expect(screen.queryByTestId('quick-save')).toBeNull();
    expect(readGuestIntent()).not.toBeNull();
  });

  it('Follow and other actions just return to the page (never followed automatically); signing out forgets them', () => {
    rememberGuestIntent({ kind: 'follow', returnTo: '/u/alice' });
    h.auth = { user: { id: 'me' }, loading: false };
    const r = wrap(<GuestIntentJanitor />, '/u/alice');
    expect(readGuestIntent()).toBeNull();
    r.unmount();
    rememberGuestIntent({ kind: 'save', collectionId: 'c1', itemId: 'i1', returnTo: '/picks/c1' });
    const s = wrap(<GuestIntentJanitor />, '/picks/c1');
    expect(readGuestIntent()).not.toBeNull(); // left for the collection page
    h.auth = { user: null, loading: false };
    s.rerender(tree(<GuestIntentJanitor />, '/picks/c1'));
    expect(readGuestIntent()).toBeNull();
  });
});

describe('pending actions: only internal paths, only for 30 minutes', () => {
  it('rejects outside destinations and expires', () => {
    for (const bad of ['//evil.example/x', 'https://evil.example', '\\\\evil', 'javascript:alert(1)']) {
      rememberGuestIntent({ kind: 'account', returnTo: bad });
      expect(readGuestIntent(), bad).toBeNull();
      expect(peekReturnTo(), bad).toBeNull();
    }
    rememberGuestIntent({ kind: 'account', returnTo: '/u/alice' });
    expect(readGuestIntent(Date.now() + GUEST_INTENT_TTL_MS + 1)).toBeNull();
    expect(localStorage.getItem('afiyeat.guest_intent')).toBeNull(); // stale ones are deleted
    localStorage.setItem('afiyeat.guest_intent', JSON.stringify({ kind: 'save', returnTo: '/picks/c1', at: Date.now() })); // malformed
    expect(readGuestIntent()).toBeNull();
    localStorage.setItem('afiyeat.guest_intent', '{not json');
    expect(readGuestIntent()).toBeNull();
    rememberGuestIntent({ kind: 'account', returnTo: '/picks' });
    clearGuestIntent();
    expect(readGuestIntent()).toBeNull();
  });
});

describe('people, profiles and lists without an account', () => {
  it('search: guest_search_profiles only after 2 letters; results link to profiles', async () => {
    h.rpc.mockImplementation((fn: string, a: Record<string, unknown>) => (fn === 'guest_search_profiles'
      ? ok(a.p_query === 'ali' ? [{ user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38' }] : [])
      : Promise.reject(new Error(fn))));
    wrap(<GuestPeoplePage />, '/people?q=a');
    expect(screen.getByText(/Type at least 2 letters/)).toBeTruthy();
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find people' }), { target: { value: 'ali' } });
    fireEvent.submit(screen.getByRole('search'));
    expect((await screen.findByRole('link', { name: /Alice/ })).getAttribute('href')).toBe('/u/u1');
    expect(h.rpc).toHaveBeenCalledWith('guest_search_profiles', { p_query: 'ali', p_limit: 20, p_offset: 0 });
  });

  it('a profile shows only the lists the owner chose; Follow asks for an account', async () => {
    h.rpc.mockImplementation(() => ok({ user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38', list_count: 1,
      lists: [{ list_id: 'l1', name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 2 }] }));
    wrap(null, '/u/u1', <Route path="/u/:userId" element={<GuestProfilePage />} />);
    expect((await screen.findByRole('link', { name: /Wines I love/ })).getAttribute('href')).toBe('/u/u1/lists/l1');
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }));
    expect(await screen.findByText('Create an account to follow Alice.')).toBeTruthy();
  });

  it('a profile that isn\'t open to guests says so (no hint of what it holds)', async () => {
    h.rpc.mockImplementation(() => ok(null));
    wrap(null, '/u/u2', <Route path="/u/:userId" element={<GuestProfilePage />} />);
    expect(await screen.findByText('This profile isn’t available without an account')).toBeTruthy();
  });

  it('CP20: a guest list whose refresh fails (access not re-verified) is replaced by the failure, never kept', async () => {
    const LIST = { list_id: 'l1', user_id: 'u1', name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 1,
      owner: { user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38' },
      items: [{ name: 'Barolo 2016', categories: ['Red'] }] };
    let fail = false;
    h.rpc.mockImplementation(() => (fail ? Promise.resolve({ data: null, error: { code: '500', message: 'offline' } }) : ok(LIST)));
    wrap(null, '/u/u1/lists/l1', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByText('Barolo 2016')).toBeTruthy();
    fail = true;
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByTestId('load-failure')).toBeTruthy();
    expect(screen.queryByText('Barolo 2016')).toBeNull();
    // Revoked (the server now answers "nothing"): the sign-in invite, not the old list.
    fail = false;
    h.rpc.mockImplementation(() => ok(null));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('guest-sign-in-invite')).toBeTruthy();
    expect(screen.queryByText('Barolo 2016')).toBeNull();
  });

  it('CP20.1: a guest list loaded fine, then the guest reader becomes unavailable: invite, no cached list', async () => {
    const LIST = { list_id: 'l1', user_id: 'u1', name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 1,
      owner: { user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38' },
      items: [{ name: 'Barolo 2016', categories: ['Red'] }] };
    h.rpc.mockImplementation(() => ok(LIST));
    wrap(null, '/u/u1/lists/l1', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByText('Barolo 2016')).toBeTruthy();
    h.rpc.mockImplementation(() => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.guest_list' } }));
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByTestId('guest-sign-in-invite')).toBeTruthy();
    expect(screen.queryByText('Barolo 2016')).toBeNull();
    expect(screen.queryByText('Wines I love')).toBeNull();
  });

  it('drops the entire list when the next page reports access loss', async () => {
    h.rpc.mockImplementationOnce(() => ok({
      list_id: 'l1', user_id: 'u1', name: 'Wines I love', preset_key: 'wines', item_count: 21,
      owner: { user_id: 'u1', username: 'alice_eats', display_name: 'Alice' },
      items: Array.from({ length: 20 }, (_, i) => ({ name: 'Barolo ' + i, categories: [] })),
    })).mockImplementation(() => ok(null));
    wrap(null, '/u/u1/lists/l1', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByText('Barolo 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(screen.queryByText('Barolo 1')).toBeNull());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText('Wines I love')).toBeNull();
  });

  it('CP20.1: guest pages are re-checked on every visit and not kept afterwards', async () => {
    const LIST = { list_id: 'l1', user_id: 'u1', name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 1,
      owner: { user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38' },
      items: [{ name: 'Barolo 2016', categories: ['Red'] }] };
    h.rpc.mockImplementation(() => ok(LIST));
    const r = wrap(null, '/u/u1/lists/l1', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByText('Barolo 2016')).toBeTruthy();
    r.unmount();
    await waitFor(() => expect(client.getQueryCache().findAll({ queryKey: ['guest'] })).toHaveLength(0));
  });

  it('CP20: the homepage Picks section disappears when a refresh fails, rather than showing earlier picks', async () => {
    let fail = false;
    h.rpc.mockImplementation(() => (fail ? Promise.resolve({ data: null, error: { code: '500', message: 'offline' } }) : ok(GUEST_COLLECTIONS)));
    wrap(<Index />, '/');
    expect(await screen.findByText('Chicago - Coffee')).toBeTruthy();
    fail = true;
    await act(async () => { await client.refetchQueries(); });
    await waitFor(() => expect(screen.queryByText('Chicago - Coffee')).toBeNull());
    expect(screen.queryByTestId('home-picks')).toBeNull();
  });

  it('a guest list shows names and categories; any other list link invites sign-in without the old preview', async () => {
    h.rpc.mockImplementation((_fn: string, a: Record<string, unknown>) => ok(a.p_list_id === 'l1'
      ? { list_id: 'l1', user_id: 'u1', name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 1,
        owner: { user_id: 'u1', username: 'alice_eats', display_name: 'Alice', avatar_emoji: '🦊', avatar_color: '#194B38' },
        items: [{ name: 'Barolo 2016', categories: ['Red'] }] }
      : null));
    const r = wrap(null, '/u/u1/lists/l1', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByText('Barolo 2016')).toBeTruthy();
    expect(screen.getByText('Red')).toBeTruthy();
    expect(screen.getByRole('link', { name: /A list by Alice/ }).getAttribute('href')).toBe('/u/u1');
    r.unmount();
    wrap(null, '/u/u1/lists/l9', <Route path="/u/:userId/lists/:listId" element={<GuestListPage />} />);
    expect(await screen.findByTestId('guest-sign-in-invite')).toBeTruthy();
    expect(screen.getByText('Sign in to see this list')).toBeTruthy();
    expect(screen.queryByTestId('existing-preview')).toBeNull();
    expect(h.rpc.mock.calls.map((c) => c[0])).not.toContain('get_shared_preview');
  });

  it('routes: signed-in people get the ordinary profile and never call the guest readers', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/path="\/u\/:userId" element=\{<GuestAware guest=\{<GuestProfilePage \/>\} member=\{<PublicProfile \/>\} \/>\}/);
    expect(app).toMatch(/path="\/u\/:userId\/lists\/:listId" element=\{<GuestAware guest=\{<GuestListPage \/>\} member=\{<PublicListDetail \/>\} \/>\}/);
    expect(app).toMatch(/if \(loading\) return null;\s*return <>\{user \? member : guest\}<\/>;/);
  });
});

describe('caches: guest and account data never mix', () => {
  function Probe({ k }: { k: string[] }) {
    const q = useQuery({ queryKey: k, queryFn: () => `fetched:${k.join('/')}`, staleTime: Infinity });
    return <span data-testid={k.join('/')}>{String(q.data)}</span>;
  }
  it('guest data lives under its own keys and is dropped when someone signs in, and again on sign out', async () => {
    const tree = () => (
      <QueryClientProvider client={client}><MemoryRouter><AccountBoundary><Probe k={['guest', 'profile', 'u1']} /></AccountBoundary></MemoryRouter></QueryClientProvider>
    );
    const r = render(tree());
    await screen.findByText('fetched:guest/profile/u1');
    expect(client.getQueryCache().find({ queryKey: ['guest', 'profile', 'u1'] })).toBeTruthy();
    h.auth = { user: { id: 'me' }, loading: false };
    client.setQueryData(['guest', 'stale'], 'guest-only');
    await act(async () => { r.rerender(tree()); });
    expect(client.getQueryData(['guest', 'stale'])).toBeUndefined();
    client.setQueryData(['my-lists', 'me'], 'private');
    h.auth = { user: null, loading: false };
    await act(async () => { r.rerender(tree()); });
    expect(client.getQueryData(['my-lists', 'me'])).toBeUndefined();
    const src = readFileSync('src/lib/guest.ts', 'utf8');
    expect(src).toMatch(/all: \['guest'\] as const/);
  });
});

describe('owner and admin switches', () => {
  it('hidden while the server has no guest browsing; off by default; disabled for a private profile', async () => {
    h.auth = { user: { id: 'me' }, loading: false };
    h.rpc.mockImplementation(missing);
    const r = wrap(<GuestProfileSetting isPrivate={false} />, '/profile');
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('my_guest_visibility', {}));
    expect(screen.queryByTestId('guest-profile-setting')).toBeNull();
    r.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.rpc.mockImplementation((fn: string) => (fn === 'my_guest_visibility' ? ok({ profile: false, lists: [] }) : ok(true)));
    const s = wrap(<GuestProfileSetting isPrivate={false} />, '/profile');
    const sw = await screen.findByRole('switch', { name: /Allow people without an account to view my public profile/ });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/Anyone on the internet can see/)).toBeTruthy();
    expect(screen.getByText(/can’t be recognised while they’re signed out/)).toBeTruthy();
    fireEvent.click(sw);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_guest_profile_visibility', { p_allow: true }));
    s.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrap(<GuestProfileSetting isPrivate />, '/profile');
    expect((await screen.findByRole('switch')).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Not available while your profile is private.')).toBeTruthy();
  });

  it('a list switch only for a preset list on the profile; it reminds about the profile switch', async () => {
    h.auth = { user: { id: 'me' }, loading: false };
    h.rpc.mockImplementation((fn: string) => (fn === 'my_guest_visibility' ? ok({ profile: false, lists: [] }) : ok(true)));
    const r = wrap(<GuestListSetting list={{ id: 'l1', icon: '🍷', visibility: 'profile' }} />, '/my-lists/l1');
    const sw = await screen.findByRole('switch', { name: /Show to people without an account/ });
    expect(screen.getByText(/never your notes, ratings, prices, dates, places or photos/)).toBeTruthy();
    expect(screen.getByText(/Also turn on/)).toBeTruthy();
    fireEvent.click(sw);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_guest_list_visibility', { p_list_id: 'l1', p_allow: true }));
    r.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrap(<GuestListSetting list={{ id: 'l2', icon: '🍷', visibility: 'private' }} />, '/my-lists/l2');
    expect(await screen.findByText(/only when it’s shown on your profile/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('the admin card has the approval switch (and the server decides who may use it)', () => {
    const src = readFileSync('src/components/picks/OfficialCollectionAdminCard.tsx', 'utf8');
    expect(src).toMatch(/Visible without an account/);
    expect(src).toMatch(/setCollectionGuestVisibility\(listId, visible\)/);
  });
});

describe('CP17.1: shared links without an account', () => {
  it('a shared place invites sign-in and never asks the server (or Apple) for it', async () => {
    const { default: PublicRestaurant } = await import('@/pages/PublicRestaurant');
    wrap(null, '/r/7b000000-0000-4000-8000-000000000060', <Route path="/r/:id" element={<PublicRestaurant />} />);
    expect(await screen.findByText('Sign in to see this place')).toBeTruthy();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.from).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(peekReturnTo()).toBe('/r/7b000000-0000-4000-8000-000000000060');
  });

  it('a list preview that the server refuses invites sign-in, saying nothing about the list', async () => {
    const { SharedListPreview } = await import('@/components/sharing/SharedListPreview');
    h.rpc.mockImplementation(() => ok(null));
    wrap(<SharedListPreview listId="7b000000-0000-4000-8000-000000000024" />, '/u/u1/lists/x');
    expect(await screen.findByTestId('guest-sign-in-invite')).toBeTruthy();
    expect(screen.queryByText(/isn't available/)).toBeNull();
  });
});

describe('scope', () => {
  it('guest screens never ask Apple Maps for anything and the demo-only guest rules stay out of the app', () => {
    for (const f of ['src/pages/Guest.tsx', 'src/lib/guest.ts', 'src/components/guest/GuestChrome.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/appleMaps|resolveApplePlaces|apple-maps|mapkit/i);
    }
    // In the collection page guests get no place lookups.
    expect(readFileSync('src/pages/AfiyeatPicks.tsx', 'utf8')).toMatch(/isPlace=\{isPlace && !isGuest\}/);
    expect(readFileSync('src/demo/guest.ts', 'utf8')).toMatch(/Demo build only/);
    const app = readFileSync('src/App.tsx', 'utf8') + readFileSync('src/pages/Guest.tsx', 'utf8');
    expect(app).not.toMatch(/demo\/guest/);
  });
});
