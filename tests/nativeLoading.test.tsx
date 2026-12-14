/**
 * CP20B native-feeling loading, as production behaviour: layout skeletons with no minimum duration,
 * loading vs empty vs failed vs a failed refresh, permission-dependent content hidden when it can't be
 * re-verified, account switching and late responses, photo placeholders with a ~180 ms fade, localized
 * save/upload progress that never counts failures as uploaded, and Reduce Motion. The preview switch is
 * gone; the simulated network stays demo-only.
 */
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from './fakeSupabase';

const h = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  auth: { user: { id: 'owner' } as { id: string } | null, loading: false },
  lists: null as null | 'pending' | { data: unknown; error: unknown },
  profiles: new Map<string, { promise: Promise<{ data: unknown; error: unknown }> }>(),
  signed: { signedUrl: 'data:image/png;base64,AAAA' as string | null, loading: false, failure: null as unknown, retry: vi.fn() },
  activity: vi.fn(),
}));

// Table reads: custom_lists from h.lists, profiles search from h.profiles (by term), anything else empty.
function chain(table: string, term = ''): unknown {
  const result = () => {
    if (table === 'custom_lists' && h.lists) return h.lists;
    if (table === 'profiles' && h.profiles.has(term)) return h.profiles.get(term)!.promise;
    return { data: [], error: null, count: 0 };
  };
  const proxy: unknown = new Proxy(() => {}, {
    get: (_t, prop) => {
      if (prop === 'then') {
        return (res: (v: unknown) => unknown) => {
          const r = result();
          return r === 'pending' ? new Promise(() => {}) : Promise.resolve(r).then(res);
        };
      }
      if (prop === 'or') return (q: string) => chain(table, /%([^%]+)%/.exec(q)?.[1] ?? '');
      return () => proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}
vi.mock('@/integrations/supabase/client', () => ({
  supabase: new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'from') return (t: string) => (t.endsWith('_images') ? h.fake.client.from(t) : chain(t));
      if (prop === 'rpc') return async () => ({ data: null, error: null });
      return (h.fake?.client as unknown as Record<string | symbol, unknown>)?.[prop];
    },
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/hooks/useSignedImageUrl', () => ({ useSignedImageUrl: () => h.signed }));
vi.mock('@/hooks/useMyShareIdentity', () => ({ useMyShareIdentity: () => ({ referralCode: null, isPrivate: false }) }));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [] }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/lists/AddItemDialog', () => ({ AddItemDialog: () => null }));
vi.mock('@/components/discovery/CommunityListsBrowser', () => ({ CommunityListsBrowser: () => null }));
vi.mock('@/components/home/CircleSection', () => ({ CircleSection: () => null }));
vi.mock('@/lib/followRequests', async (orig) => ({ ...(await orig<typeof import('@/lib/followRequests')>()), usePendingRequests: () => ({ data: [] }) }));
vi.mock('@/lib/activity', async (orig) => ({ ...(await orig<typeof import('@/lib/activity')>()), fetchActivity: h.activity }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { StorageImage } from '@/components/shared/StorageImage';
import { FadeImg } from '@/components/shared/FadeImg';
import { EditorShell, useSaveProgress } from '@/components/editor/CompactEditor';
import { Bone, IndeterminateBar, LoadFailure, QueryBoundary, RowsSkeleton, StaleNotice, StatValue } from '@/components/loading/LoadStates';
import { Skeleton } from '@/components/ui/skeleton';
import { AccountBoundary } from '@/components/layout/AccountBoundary';
import { PeopleResults } from '@/components/search/PeopleResults';
import { uploadCustomListPhotos, uploadRestaurantPhotos } from '@/lib/photoUpload';
import MyLists from '@/pages/MyLists';
import Activity from '@/pages/Activity';

let client: QueryClient;
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  localStorage.clear();
  h.fake = createFakeSupabase();
  h.auth = { user: { id: 'owner' }, loading: false };
  h.lists = null;
  h.profiles.clear();
  h.activity.mockReset();
  h.signed = { signedUrl: 'data:image/png;base64,AAAA', loading: false, failure: null, retry: vi.fn() };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

/** A screen with one query whose answers the test controls. */
function Probe({ fetcher, hideOnError }: { fetcher: () => Promise<string[]>; hideOnError?: boolean }) {
  const q = useQuery({ queryKey: ['probe'], queryFn: fetcher });
  return (
    <QueryBoundary query={q} what="things" hideOnError={hideOnError} skeleton={<RowsSkeleton rows={2} />}>
      {(q.data ?? []).length === 0 ? <p>Nothing here yet</p> : <ul>{q.data!.map((x) => <li key={x}>{x}</li>)}</ul>}
    </QueryBoundary>
  );
}

describe('loading, empty, failed and refresh-failed are all different', () => {
  it('slow: the layout skeleton until the data arrives, then the content at once (no minimum duration)', async () => {
    const d = deferred<string[]>();
    wrap(<Probe fetcher={() => d.promise} />);
    expect(screen.getByTestId('rows-skeleton')).toBeTruthy();
    await act(async () => { d.resolve(['Barolo']); });
    expect(await screen.findByText('Barolo')).toBeTruthy();
    expect(screen.queryByTestId('rows-skeleton')).toBeNull();
  });

  it('fast: no skeleton lingers once data is there', async () => {
    wrap(<Probe fetcher={async () => ['Barolo']} />);
    expect(await screen.findByText('Barolo')).toBeTruthy();
    expect(screen.queryByTestId('rows-skeleton')).toBeNull();
  });

  it('genuinely empty is the empty state; a failed first load is an error with Try again, never empty', async () => {
    const r = wrap(<Probe fetcher={async () => []} />);
    expect(await screen.findByText('Nothing here yet')).toBeTruthy();
    r.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let fail = true;
    wrap(<Probe fetcher={async () => { if (fail) throw new Error('offline'); return ['Barolo']; }} />);
    expect(await screen.findByTestId('load-failure')).toBeTruthy();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Barolo')).toBeTruthy();
  });

  it('personal content: a failed background refresh keeps what is shown, with a small notice and Retry', async () => {
    let fail = false;
    wrap(<Probe fetcher={async () => { if (fail) throw new Error('offline'); return ['Barolo']; }} />);
    expect(await screen.findByText('Barolo')).toBeTruthy();
    fail = true;
    await act(async () => { await client.refetchQueries(); });
    expect((await screen.findByTestId('stale-notice')).textContent).toContain('Couldn’t refresh');
    expect(screen.getByText('Barolo')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByTestId('stale-notice')).toBeNull());
  });

  it('permission-dependent content: a failed refresh replaces what was shown (access not re-verified)', async () => {
    let fail = false;
    wrap(<Probe hideOnError fetcher={async () => { if (fail) throw new Error('offline'); return ['Their list']; }} />);
    expect(await screen.findByText('Their list')).toBeTruthy();
    fail = true;
    await act(async () => { await client.refetchQueries(); });
    expect(await screen.findByTestId('load-failure')).toBeTruthy();
    expect(screen.queryByText('Their list')).toBeNull();
  });

  it('numbers that are not known are never shown as 0', () => {
    const r = render(<p>To Go <StatValue known={false} value={0} /></p>);
    expect(r.container.textContent).not.toContain('0');
    expect(screen.getByTestId('stat-pending')).toBeTruthy();
    r.unmount();
    render(<p><StatValue known value={0} /></p>);
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('offline wording, and the stale notice can carry its own message', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<><LoadFailure what="this list" onRetry={vi.fn()} /><StaleNotice onRetry={vi.fn()} message="Couldn’t load your counts." /></>);
    expect(screen.getByText('You’re offline')).toBeTruthy();
    expect(screen.getByText('Couldn’t load your counts.')).toBeTruthy();
  });
});

describe('screens', () => {
  it('Lists: the chosen layout while loading (header kept), an error when the load fails, the empty state when empty', async () => {
    h.lists = 'pending';
    let r = wrap(<MyLists />);
    expect(screen.getByRole('heading', { name: 'Lists' })).toBeTruthy();
    expect(r.container.querySelector('.grid, [data-testid="rows-skeleton"]')).toBeTruthy();
    expect(screen.queryByText('Surprise me')).toBeNull();
    r.unmount();

    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.lists = { data: null, error: { message: 'offline' } };
    r = wrap(<MyLists />);
    expect(await screen.findByText('Couldn’t load your lists')).toBeTruthy();
    expect(screen.queryByText('Surprise me')).toBeNull();
    r.unmount();

    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.lists = { data: [], error: null };
    wrap(<MyLists />);
    expect(await screen.findByText('Surprise me')).toBeTruthy();
    expect(screen.queryByTestId('load-failure')).toBeNull();
  });

  it('Lists while the account is still being checked: the frame and skeleton, not a page spinner', () => {
    h.auth = { user: null, loading: true };
    wrap(<MyLists />);
    expect(screen.getByRole('heading', { name: 'Lists' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: /loading/i }) ?? document.querySelector('.grid')).toBeTruthy();
  });

  it('Activity: rows while loading; a failure is not "Nothing new yet"; empty is', async () => {
    const d = deferred<unknown[]>();
    h.activity.mockReturnValueOnce(d.promise);
    let r = wrap(<Activity />);
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeTruthy();
    expect(screen.getByTestId('rows-skeleton')).toBeTruthy();
    await act(async () => { d.resolve([]); });
    expect(await screen.findByText('Nothing new yet')).toBeTruthy();
    r.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.activity.mockRejectedValueOnce(new Error('offline'));
    r = wrap(<Activity />);
    expect(await screen.findByText('Couldn’t load your activity')).toBeTruthy();
    expect(screen.queryByText('Nothing new yet')).toBeNull();
  });
});

describe('foreground refresh', () => {
  it('coming back refetches stale queries on screen, but never Explore\'s Apple Maps searches', async () => {
    const { queryClient } = await import('@/lib/queryClient');
    const { focusManager, QueryObserver } = await import('@tanstack/react-query');
    queryClient.mount(); // what QueryClientProvider does in the app
    const lists = vi.fn(async () => ['Barolo']);
    const poi = vi.fn(async () => ['A café']);
    const o1 = new QueryObserver(queryClient, { queryKey: ['custom_lists', 'owner'], queryFn: lists, staleTime: 0 });
    const o2 = new QueryObserver(queryClient, { queryKey: ['explore-poi', 'coffee', 'r1'], queryFn: poi, staleTime: 0 });
    const u1 = o1.subscribe(() => {}); const u2 = o2.subscribe(() => {});
    await waitFor(() => expect(lists).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(poi).toHaveBeenCalledTimes(1));
    act(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
    await waitFor(() => expect(lists).toHaveBeenCalledTimes(2));
    expect(poi).toHaveBeenCalledTimes(1);
    u1(); u2(); focusManager.setFocused(undefined); queryClient.clear(); queryClient.unmount();
  });

  it('on iPhone, the app becoming active is what counts as coming back', () => {
    const src = readFileSync('src/lib/queryClient.ts', 'utf8');
    expect(src).toMatch(/App\.addListener\('appStateChange', \(\{ isActive \}\) => focusManager\.setFocused\(isActive\)\)/);
    expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/installForegroundRefresh\(\);/);
  });
});

describe('account switching and late responses', () => {
  function Mine() {
    const { user } = (h.auth);
    const qc = useQueryClient();
    const q = useQuery({ queryKey: ['mine', user?.id], queryFn: () => (window as unknown as { __fetch: (id: string) => Promise<string> }).__fetch(user!.id), enabled: !!user });
    return <p data-testid="mine">{q.data ?? '-'}{qc.getQueryCache().getAll().length}</p>;
  }

  it('switching accounts clears the cache, and a late answer for the previous account never shows', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<string>>>();
    (window as unknown as { __fetch: (id: string) => Promise<string> }).__fetch = (id) => {
      const d = deferred<string>(); pending.set(id, d); return d.promise;
    };
    h.auth = { user: { id: 'alice' }, loading: false };
    const tree = () => <QueryClientProvider client={client}><AccountBoundary><Mine /></AccountBoundary></QueryClientProvider>;
    const r = render(tree());
    await waitFor(() => expect(pending.has('alice')).toBe(true));
    // Switch to Bob before Alice's data arrives.
    h.auth = { user: { id: 'bob' }, loading: false };
    r.rerender(tree());
    await waitFor(() => expect(pending.has('bob')).toBe(true));
    await act(async () => { pending.get('alice')!.resolve('ALICE-PRIVATE'); });
    expect(client.getQueryData(['mine', 'alice'])).toBeUndefined();
    expect(screen.getByTestId('mine').textContent).not.toContain('ALICE');
    await act(async () => { pending.get('bob')!.resolve('bob-data'); });
    await waitFor(() => expect(screen.getByTestId('mine').textContent).toContain('bob-data'));
    expect(client.getQueryData(['mine', 'alice'])).toBeUndefined();
  });

  it('people search: a slow earlier search that answers last never replaces the newer results', async () => {
    const slow = deferred<{ data: unknown; error: unknown }>();
    h.profiles.set('al', { promise: slow.promise });
    h.profiles.set('bob', { promise: Promise.resolve({ data: [{ id: 'p2', user_id: 'u2', username: 'bob', display_name: 'Bob', avatar_emoji: null, avatar_color: null, is_private: false }], error: null }) });
    const r = wrap(<PeopleResults query="al" />);
    await new Promise((res) => setTimeout(res, 350));
    r.rerender(<QueryClientProvider client={client}><MemoryRouter><PeopleResults query="bob" /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Bob')).toBeTruthy();
    await act(async () => {
      slow.resolve({ data: [{ id: 'p1', user_id: 'u1', username: 'alice', display_name: 'Alice', avatar_emoji: null, avatar_color: null, is_private: false }], error: null });
    });
    expect(screen.queryByText('Alice')).toBeNull();
    expect(screen.getByText('Bob')).toBeTruthy();
  });

  it('people search: a failed search is an error with Try again, not "No users found"', async () => {
    h.profiles.set('zed', { promise: Promise.resolve({ data: null, error: { message: 'offline' } }) });
    wrap(<PeopleResults query="zed" />);
    expect(await screen.findByText('Couldn’t load people')).toBeTruthy();
    expect(screen.queryByText(/No users found/)).toBeNull();
  });
});

describe('photos', () => {
  it('a neutral placeholder holds the space (no spinner); the photo fades in over ~180 ms once loaded', () => {
    render(<div style={{ width: 100, height: 100 }}><StorageImage value="custom-list-images/a.jpg" alt="Wine" /></div>);
    expect(screen.getByTestId('photo-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('photo-loading')).toBeNull();
    const img = screen.getByAltText('Wine');
    expect(img.className).toMatch(/opacity-0/);
    expect(img.className).toMatch(/duration-\[180ms\]/);
    fireEvent.load(img);
    expect(img.className).toMatch(/opacity-100/);
    expect(screen.queryByTestId('photo-placeholder')).toBeNull();
  });

  it('"Photo unavailable" and Retry are kept', () => {
    h.signed = { signedUrl: null, loading: false, failure: new Error('x'), retry: vi.fn() };
    render(<StorageImage value="custom-list-images/a.jpg" alt="Wine" />);
    expect(screen.getByText('Photo unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading photo' }));
    expect(h.signed.retry).toHaveBeenCalled();
  });

  it('FadeImg (cards, thumbnails, detail photos) fades in only after a real load and keeps onError', () => {
    const onError = vi.fn();
    render(<FadeImg src="data:image/png;base64,AAAA" alt="Card" onError={onError} />);
    const img = screen.getByAltText('Card');
    expect(img.className).toMatch(/opacity-0/);
    fireEvent.error(img);
    expect(onError).toHaveBeenCalled();
    fireEvent.load(img);
    expect(img.className).toMatch(/opacity-100/);
  });

  it('every photo renderer uses the placeholder + fade, not a spinner', () => {
    for (const f of ['src/components/restaurants/RestaurantCard.tsx', 'src/components/recipes/RecipeCard.tsx', 'src/components/lists/CustomListItemCard.tsx',
      'src/components/recipes/RecipeDetailDialog.tsx', 'src/components/lists/v2/ListItems.tsx', 'src/components/lists/v2/ItemSheet.tsx',
      'src/pages/PublicRestaurant.tsx', 'src/pages/PublicRecipe.tsx']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).toMatch(/<FadeImg/);
      expect(src, f).not.toMatch(/imageLoading \? \(\s*<div[^>]*>\s*<Spinner/);
    }
  });
});

describe('saving and uploading', () => {
  const shell = (props: { saving?: boolean; savingStatus?: { label: string; progress?: number } }) => render(
    <EditorShell open onClose={vi.fn()} title="Add to Wines" saveLabel="Add" onSave={vi.fn()} dirty={false} {...props}><p>fields</p></EditorShell>,
  );

  it('idle: the Save button reads as usual and no status line', () => {
    shell({});
    expect(screen.getByTestId('editor-save').textContent).toBe('Add');
    expect(screen.queryByTestId('save-progress')).toBeNull();
  });

  it('pending: "Saving…" on the button (still visible) and an indeterminate bar in the editor', () => {
    shell({ saving: true });
    expect(screen.getByTestId('editor-save').textContent).toBe('Saving…');
    const status = screen.getByTestId('save-progress');
    expect(status.textContent).toContain('Saving…');
    expect(status.querySelector('[data-indeterminate]')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('useSaveProgress reports only what the uploader finished: "Uploading 2 of 4", 25%', () => {
    const { result } = renderHook(() => useSaveProgress());
    expect(result.current.savingStatus).toBeUndefined();
    act(() => result.current.photoProgress.onProgress(1, 4));
    expect(result.current.savingStatus).toEqual({ label: 'Uploading 2 of 4', progress: 0.25 });
    act(() => result.current.photoProgress.onProgress(0, 1));
    expect(result.current.savingStatus).toEqual({ label: 'Uploading photo…' });
    act(() => result.current.photoProgress.onProgress(4, 4));
    expect(result.current.savingStatus).toBeUndefined(); // back to "Saving…" for the rest of the save
    shell({ saving: true, savingStatus: { label: 'Uploading 2 of 4', progress: 0.25 } });
    expect(screen.getByRole('progressbar', { name: 'Uploading 2 of 4' }).getAttribute('aria-valuenow')).toBe('25');
  });

  it('personal list photos: progress per finished photo; a refused photo is failed, not uploaded', async () => {
    h.fake.state.uploadPlan = [undefined, 'rejected'] as never;
    const seen: [number, number][] = [];
    const files = [1, 2, 3].map((i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
    const r = await uploadCustomListPhotos('user-1', 'item-1', files, { onProgress: (f, t) => seen.push([f, t]) });
    expect(seen).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
    expect(r).toMatchObject({ uploaded: 2, failed: 1 });
  });

  it('places: an unconfirmed photo counts as finished for progress but never as uploaded; partial result kept', async () => {
    h.fake.state.insertPlan.push('lost', 'rejected');
    h.fake.state.lookupPlan.push('error', 'error');
    const seen: number[] = [];
    const files = [1, 2].map((i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
    const r = await uploadRestaurantPhotos('user-1', 'r1', files, { onProgress: (f) => seen.push(f) });
    expect(seen).toEqual([0, 1, 2]);
    expect(r).toMatchObject({ uploaded: 1, failed: 1, unconfirmed: 1 });
  });

  it('every editor passes real progress: personal and shared lists, places, and the universal Add', () => {
    const custom = readFileSync('src/components/lists/AddCustomListItemDialog.tsx', 'utf8');
    expect(custom).toMatch(/saveSharedListItem\([^;]*photoProgress\)/);
    expect(custom).toMatch(/saveCustomListItem\([^;]*photoProgress\)/);
    expect(custom).toMatch(/uploadSharedListPhotos\([^;]*photoProgress\)/);
    expect(custom).toMatch(/uploadCustomListPhotos\([^;]*photoProgress\)/);
    const add = readFileSync('src/components/lists/AddItemDialog.tsx', 'utf8');
    expect(add.match(/photoProgress\)/g)?.length).toBe(3);
    expect(readFileSync('src/components/restaurants/AddRestaurantDialog.tsx', 'utf8')).toMatch(/\}, photoProgress\);/);
    for (const f of ['src/components/lists/AddCustomListItemDialog.tsx', 'src/components/lists/AddItemDialog.tsx', 'src/components/restaurants/AddRestaurantDialog.tsx']) {
      expect(readFileSync(f, 'utf8'), f).toMatch(/savingStatus=\{savingStatus\}/);
    }
  });

  it('shared list photos report the same real progress - and refused uploads are never counted as uploaded', async () => {
    // The test storage refuses this bucket's paths, so both uploads fail: progress still advances (they
    // are finished), the result says 0 uploaded.
    const { uploadSharedListPhotos } = await import('@/lib/photoUpload');
    const seen: number[] = [];
    const files = [1, 2].map((i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
    const r = await uploadSharedListPhotos('user-1', 'shared-1', 'item-1', files, { onProgress: (f) => seen.push(f) });
    expect(seen).toEqual([0, 1, 2]);
    expect(r).toMatchObject({ uploaded: 0, failed: 2 });
  });
});

describe('Reduce Motion', () => {
  it('skeletons stop pulsing, photos don’t fade, progress bars don’t slide', () => {
    const { container } = render(<><Skeleton data-testid="sk" /><Bone className="x" /><IndeterminateBar /><FadeImg src="data:," alt="f" /></>);
    expect(screen.getByTestId('sk').className).toMatch(/motion-reduce:animate-none/);
    expect(container.querySelector('.x')!.className).toMatch(/motion-reduce:animate-none/);
    expect(container.querySelector('[data-indeterminate]')!.className).toMatch(/motion-reduce:animate-none/);
    expect(screen.getByAltText('f').className).toMatch(/motion-reduce:transition-none/);
  });
});

describe('the preview is gone; the network simulation stays demo-only', () => {
  it('no Current/Proposed switch anywhere in the app', () => {
    expect(existsSync('src/lib/loadingStyle.ts')).toBe(false);
    expect(execSync("grep -rln 'useProposedLoading\\|LOADING_STYLE\\|loadingStyle' src || true").toString().trim()).toBe('');
    expect(readFileSync('src/demo/loadingPreview.ts', 'utf8')).not.toMatch(/Proposed|Current/);
  });

  it('only the demo client imports the network simulation', () => {
    const importers = execSync("grep -rl \"demo/loadingPreview\\|from './loadingPreview'\" src || true").toString().trim().split('\n').filter(Boolean);
    expect(importers).toEqual(['src/demo/demoClient.ts']);
  });

  it('no persistent query cache was added; AccountBoundary still clears everything on an account change', () => {
    expect(execSync("grep -rl 'persistQueryClient\\|createSyncStoragePersister\\|PersistQueryClientProvider' src || true").toString().trim()).toBe('');
    expect(readFileSync('src/components/layout/AccountBoundary.tsx', 'utf8')).toMatch(/void queryClient\.cancelQueries\(\);\s*queryClient\.clear\(\);\s*clearSignedUrlCache\(\);/);
  });
});
