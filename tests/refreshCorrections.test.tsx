/**
 * CP20.1 focused corrections: foreground refresh only for the visible screen (hidden persistent tabs wait
 * and revalidate when shown, keeping their state), one "came back" per return even when native and
 * browser events overlap, no repeated Apple Maps searches or place lookups, offline first loads and
 * reconnection, paused queries never read as empty, and the remaining misleading counts / empty states
 * in Lists and Explore.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { focusManager, onlineManager, QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  native: false,
  appListener: null as null | ((s: { isActive: boolean }) => void),
  invoke: vi.fn(),
  auth: { user: { id: 'owner' } as { id: string } | null, loading: false },
  tables: {} as Record<string, { data: unknown; error: unknown }>,
}));
vi.mock('@/lib/native', async (orig) => ({ ...(await orig<typeof import('@/lib/native')>()), isNative: () => h.native }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (_e: string, cb: (s: { isActive: boolean }) => void) => { h.appListener = cb; return { remove: async () => { h.appListener = null; } }; } },
}));
function chain(table: string): unknown {
  const proxy: unknown = new Proxy(() => {}, {
    get: (_t, prop) => (prop === 'then'
      ? (res: (v: unknown) => unknown) => Promise.resolve(h.tables[table] ?? { data: [], error: null, count: 0 }).then(res)
      : () => proxy),
    apply: () => proxy,
  });
  return proxy;
}
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'owner' } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: (...a: unknown[]) => h.invoke(...a) },
    from: (t: string) => chain(t),
    rpc: async () => ({ data: null, error: null }),
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/hooks/useMyShareIdentity', () => ({ useMyShareIdentity: () => ({ referralCode: null, isPrivate: false }) }));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [] }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/lists/AddItemDialog', () => ({ AddItemDialog: () => null }));
vi.mock('@/components/discovery/CommunityListsBrowser', () => ({ CommunityListsBrowser: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@/pages/Explore', () => ({ default: () => <p>Explore page</p> }));
vi.mock('@/pages/Activity', () => ({ default: () => <p>Activity page</p> }));
vi.mock('@/pages/Friends', () => ({ default: () => <p>Friends page</p> }));

import { installForegroundRefresh, NO_FOREGROUND_REFRESH, queryClient as appClient } from '@/lib/queryClient';
import { ScreenVisibleContext, useQuery } from '@/lib/screenQuery';
import { loadPhase, QueryBoundary, RowsSkeleton } from '@/components/loading/LoadStates';
import { withApplePlaceDetails, clearApplePlaceMemory } from '@/lib/appleMaps';
import MyLists from '@/pages/MyLists';
import { ListDiscovery } from '@/components/explore/ListDiscovery';

/** A client with the app's real defaults (foreground rules, network mode), quick to fail in tests. */
const appLikeClient = () => {
  const d = appClient.getDefaultOptions();
  return new QueryClient({ defaultOptions: { ...d, queries: { ...d.queries, retry: false } } });
};
let client: QueryClient;
let uninstall: () => void = () => {};
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const setVisibility = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
};
/** Makes everything currently cached stale, as after some time away. */
const age = () => client.getQueryCache().getAll().forEach((q) => q.setState({ ...q.state, dataUpdatedAt: 1 }));

beforeEach(() => {
  client = appLikeClient();
  h.native = false;
  h.appListener = null;
  h.invoke.mockReset();
  h.auth = { user: { id: 'owner' }, loading: false };
  h.tables = {};
  clearApplePlaceMemory();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  uninstall();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

function Screen({ name, qk, fetcher }: { name: string; qk: QueryKey; fetcher: () => Promise<string> }) {
  const q = useQuery({ queryKey: qk, queryFn: fetcher });
  const [taps, setTaps] = useState(0);
  return (
    <section aria-label={name}>
      <p>{name}: {q.data ?? '…'}</p>
      <button onClick={() => setTaps((n) => n + 1)}>{name} taps {taps}</button>
    </section>
  );
}

describe('foreground refresh: the visible screen only', () => {
  it('returning refreshes the visible tab; a hidden tab waits, then revalidates when shown, keeping its state', async () => {
    uninstall = installForegroundRefresh();
    const lists = vi.fn(async () => 'lists v1');
    const activity = vi.fn(async () => 'activity v1');
    const tree = (active: 'lists' | 'activity') => (
      <>
        <ScreenVisibleContext.Provider value={active === 'lists'}><Screen name="Lists" qk={['custom_lists']} fetcher={lists} /></ScreenVisibleContext.Provider>
        <ScreenVisibleContext.Provider value={active === 'activity'}><Screen name="Activity" qk={['activity']} fetcher={activity} /></ScreenVisibleContext.Provider>
      </>
    );
    const r = wrap(tree('activity'));
    await screen.findByText('Activity: activity v1');
    // Lists was mounted hidden from the start (a visited tab now in the background).
    r.rerender(<QueryClientProvider client={client}><MemoryRouter>{tree('lists')}</MemoryRouter></QueryClientProvider>);
    await screen.findByText('Lists: lists v1');
    fireEvent.click(screen.getByRole('button', { name: 'Lists taps 0' }));
    r.rerender(<QueryClientProvider client={client}><MemoryRouter>{tree('activity')}</MemoryRouter></QueryClientProvider>);
    lists.mockClear(); activity.mockClear();
    age();

    act(() => { setVisibility('hidden'); setVisibility('visible'); });
    await waitFor(() => expect(activity).toHaveBeenCalledTimes(1));
    expect(lists).not.toHaveBeenCalled(); // hidden tab: not refreshed on return

    lists.mockResolvedValue('lists v2');
    r.rerender(<QueryClientProvider client={client}><MemoryRouter>{tree('lists')}</MemoryRouter></QueryClientProvider>);
    await screen.findByText('Lists: lists v2'); // revalidated on being shown
    expect(lists).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Lists taps 1' })).toBeTruthy(); // its state survived
  });

  it('PersistentTabs gives each hidden tab the hidden screen context', async () => {
    const src = (await import('node:fs')).readFileSync('src/components/layout/PersistentTabs.tsx', 'utf8');
    expect(src).toMatch(/<ScreenVisibleContext\.Provider value=\{path === activePath\}>\s*<Page \/>/);
  });

  it('nothing refreshes while the app is in the background, and there is no polling', async () => {
    uninstall = installForegroundRefresh();
    const f = vi.fn(async () => 'x');
    wrap(<Screen name="Lists" qk={['custom_lists']} fetcher={f} />);
    await screen.findByText('Lists: x');
    f.mockClear(); age();
    act(() => setVisibility('hidden'));
    await new Promise((res) => setTimeout(res, 50));
    expect(f).not.toHaveBeenCalled();
    expect(appClient.getDefaultOptions().queries?.refetchInterval).toBe(false);
  });
});

describe('one refresh per return', () => {
  it('web: repeated "visible" events refresh once', async () => {
    uninstall = installForegroundRefresh();
    const f = vi.fn(async () => 'x');
    wrap(<Screen name="Lists" qk={['custom_lists']} fetcher={f} />);
    await screen.findByText('Lists: x');
    f.mockClear(); age();
    act(() => { setVisibility('hidden'); setVisibility('visible'); setVisibility('visible'); window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    await new Promise((res) => setTimeout(res, 50));
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('iPhone: the app becoming active is the only source - overlapping web-view events add nothing', async () => {
    h.native = true;
    uninstall = installForegroundRefresh();
    await waitFor(() => expect(h.appListener).toBeTruthy());
    const f = vi.fn(async () => 'x');
    wrap(<Screen name="Lists" qk={['custom_lists']} fetcher={f} />);
    await screen.findByText('Lists: x');
    f.mockClear(); age();
    act(() => {
      h.appListener!({ isActive: false });
      setVisibility('hidden');
      h.appListener!({ isActive: true });
      setVisibility('visible');
      h.appListener!({ isActive: true });
    });
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    await new Promise((res) => setTimeout(res, 50));
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('no unnecessary Apple Maps requests', () => {
  it('Explore\'s Apple searches never refresh on return; saved places reuse the in-memory Apple details', async () => {
    uninstall = installForegroundRefresh();
    h.invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string; ids: string[] } }) => ({
      data: { places: Object.fromEntries(body.ids.map((id) => [id, { id, name: 'Vista', address: '1 Main St', latitude: 1, longitude: 2, category: null, countryCode: 'US' }])) },
      error: null,
    }));
    const listFetch = vi.fn(async () => {
      const rows = await withApplePlaceDetails([{ apple_place_id: 'I1', address: null, latitude: null, longitude: null }]);
      return rows[0].address ?? '';
    });
    const poiFetch = vi.fn(async () => 'cafés');
    wrap(<><Screen name="List" qk={['custom_list_items', 'l1']} fetcher={listFetch} /><Screen name="Map" qk={['explore-poi', 'coffee', 'r1']} fetcher={poiFetch} /></>);
    await screen.findByText('List: 1 Main St');
    await screen.findByText('Map: cafés');
    expect(h.invoke).toHaveBeenCalledTimes(1);
    listFetch.mockClear(); poiFetch.mockClear(); age();

    act(() => { setVisibility('hidden'); setVisibility('visible'); });
    await waitFor(() => expect(listFetch).toHaveBeenCalledTimes(1));
    expect(poiFetch).not.toHaveBeenCalled();
    expect(h.invoke).toHaveBeenCalledTimes(1); // the list refreshed without asking Apple again
    for (const k of ['explore-poi', 'explore-area-name', 'discovery-places', 'official-item-place']) expect(NO_FOREGROUND_REFRESH.has(k)).toBe(true);
  });
});

function Probe({ fetcher }: { fetcher: () => Promise<string[]> }) {
  const q = useQuery({ queryKey: ['probe'], queryFn: fetcher });
  return (
    <QueryBoundary query={q} what="things" skeleton={<RowsSkeleton rows={2} />}>
      {(q.data ?? []).length === 0 ? <p>Nothing here yet</p> : <p>{q.data!.join(', ')}</p>}
    </QueryBoundary>
  );
}

describe('offline', () => {
  it('a first load while offline ends as "You\'re offline" (never empty) and loads by itself on reconnection', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => onlineManager.setOnline(false));
    let up = false;
    wrap(<Probe fetcher={async () => { if (!up) throw new TypeError('Failed to fetch'); return ['Barolo']; }} />);
    expect(await screen.findByText('You’re offline')).toBeTruthy();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    up = true;
    online.mockReturnValue(true);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText('Barolo')).toBeTruthy();
  });

  it('a query paused for a connection is never read as an empty result', () => {
    const paused = { isLoading: false, isError: false, dataUpdatedAt: 0, refetch: () => {}, fetchStatus: 'paused' as const };
    expect(loadPhase(paused).phase).toBe('failed');
    expect(loadPhase({ ...paused, dataUpdatedAt: 5 })).toEqual({ phase: 'ready', refreshFailed: true });
    expect(appClient.getDefaultOptions().queries?.networkMode).toBe('always');
  });

  it('confirmed personal content stays during a dropped connection, with a notice', async () => {
    let up = true;
    wrap(<Probe fetcher={async () => { if (!up) throw new TypeError('Failed to fetch'); return ['Barolo']; }} />);
    expect(await screen.findByText('Barolo')).toBeTruthy();
    up = false;
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByTestId('stale-notice')).toBeTruthy();
    expect(screen.getByText('Barolo')).toBeTruthy();
  });
});

describe('Lists: shared lists and counts', () => {
  const LIST = { id: 'l1', user_id: 'owner', name: 'Wines', icon: '🍷', color: null, visibility: 'profile', created_at: '2026-01-01' };

  it('Shared tab: loading, a failure (not "No shared lists yet"), and genuinely empty are distinct', async () => {
    h.tables = { custom_lists: { data: [LIST], error: null }, shared_lists: { data: null, error: { message: 'offline' } } };
    const r = wrap(<MyLists />);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Shared/ }), { button: 0 });
    expect(await screen.findByText('Couldn’t load your shared lists')).toBeTruthy();
    expect(screen.queryByText('No shared lists yet')).toBeNull();
    r.unmount();
    client = appLikeClient();
    h.tables.shared_lists = { data: [], error: null };
    wrap(<MyLists />);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Shared/ }), { button: 0 });
    expect(await screen.findByText('No shared lists yet')).toBeTruthy();
  });

  it('item and place counts that failed to load are left out, never shown as 0', async () => {
    h.tables = {
      custom_lists: { data: [LIST], error: null },
      custom_list_items: { data: null, error: { message: 'offline' } },
      restaurants: { data: null, error: { message: 'offline' } },
    };
    wrap(<MyLists />);
    expect(await screen.findByText('Wines')).toBeTruthy();
    await new Promise((res) => setTimeout(res, 30));
    expect(screen.queryByText(/^0 (wines|places|items)/)).toBeNull();
    expect(screen.queryByText(/0 places · Pinned/)).toBeNull();
    expect(screen.getByText('Pinned')).toBeTruthy();
  });
});

describe('Explore: saved places that failed to load', () => {
  it('Discovery says so instead of "You haven\'t saved any" or "nothing to explore"', async () => {
    const retry = vi.fn();
    wrap(<ListDiscovery filter={{ id: 'wines', preset: (await import('@/lib/quickSave')).presetByKey('wines')! } as never}
      query="" saved={[]} savedLoading={false} savedFailed onRetrySaved={retry} />);
    expect(await screen.findByText('Couldn’t load your saved places.')).toBeTruthy();
    expect(screen.queryByText(/You haven't saved any/)).toBeNull();
    expect(screen.queryByText(/to explore yet/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('the map\'s saved-only status names the failure and retries the right request', async () => {
    const src = (await import('node:fs')).readFileSync('src/pages/Explore.tsx', 'utf8');
    expect(src).toMatch(/else if \(savedFailed\) status = \{ text: "Couldn't load your saved places\.", retry: \(\) => void saved\.refetch\(\) \};/);
  });
});

describe('tab scroll positions', () => {
  it('a tab keeps its scroll position when you leave and come back, even though hiding it shortens the page', async () => {
    const { PersistentTabs } = await import('@/components/layout/PersistentTabs');
    const { MemoryRouter: Router, useNavigate } = await import('react-router-dom');
    let go: (p: string) => void = () => {};
    const Nav = () => { go = useNavigate(); return null; };
    const scrolls: number[] = [];
    vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => { scrolls.push(y); }) as never);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0; });
    h.tables = { custom_lists: { data: [], error: null } };
    render(<QueryClientProvider client={client}><Router initialEntries={['/my-lists']}><Nav /><PersistentTabs /></Router></QueryClientProvider>);
    // The person scrolls Lists to 640…
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 });
    window.dispatchEvent(new Event('scroll'));
    // …switches to Activity: hiding Lists shortens the page, so by the time the app reacts the browser
    // has already clamped the position to 0.
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    act(() => go('/activity'));
    // …and comes back: Lists returns to 640.
    act(() => go('/my-lists'));
    expect(scrolls.at(-1)).toBe(640);
  });
});
