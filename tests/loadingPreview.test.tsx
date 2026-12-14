/**
 * CP20A loading preview: the switch is demo-only (production always gets 'current'), the proposed states
 * (skeletons, photo placeholder + fade, localized save/upload progress, failures that are never empty
 * lists, stale-content handling) and real upload progress. Production bundle checks live in the build step
 * (see the CP20A report); here we check the sources keep the demo pieces out of reach.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from './fakeSupabase';

const h = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  lists: null as null | 'pending' | { data: unknown; error: unknown },
  signed: { signedUrl: 'data:image/png;base64,AAAA' as string | null, loading: false, failure: null as unknown, retry: vi.fn() },
}));

// Table reads answer from h.lists for custom_lists (MyLists), otherwise empty; storage goes to the fake.
function chain(table: string): unknown {
  const result = () => (table === 'custom_lists' && h.lists ? h.lists : { data: [], error: null, count: 0 });
  const proxy: unknown = new Proxy(() => {}, {
    get: (_t, prop) => {
      if (prop === 'then') {
        return (res: (v: unknown) => unknown) => (result() === 'pending' ? new Promise(() => {}) : Promise.resolve(result()).then(res));
      }
      return () => proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}
vi.mock('@/integrations/supabase/client', () => ({
  // Resolved on use, so each test's fake storage (photo uploads) is the one answering.
  supabase: new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'from') return (t: string) => (t === 'custom_list_item_images' ? h.fake.client.from(t) : chain(t));
      if (prop === 'rpc') return async () => ({ data: null, error: null });
      return (h.fake?.client as unknown as Record<string | symbol, unknown>)?.[prop];
    },
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner' }, loading: false }) }));
vi.mock('@/hooks/useSignedImageUrl', () => ({ useSignedImageUrl: () => h.signed }));
vi.mock('@/hooks/useMyShareIdentity', () => ({ useMyShareIdentity: () => ({ referralCode: null, isPrivate: false }) }));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [] }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/lists/AddItemDialog', () => ({ AddItemDialog: () => null }));
vi.mock('@/components/discovery/CommunityListsBrowser', () => ({ CommunityListsBrowser: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { LOADING_STYLE_EVENT, LOADING_STYLE_KEY, useLoadingStyle } from '@/lib/loadingStyle';
import { StorageImage } from '@/components/shared/StorageImage';
import { EditorShell } from '@/components/editor/CompactEditor';
import { LoadFailure, StaleNotice } from '@/components/loading/LoadStates';
import { uploadCustomListPhotos } from '@/lib/photoUpload';
import MyLists from '@/pages/MyLists';

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>,
);
const proposed = () => { vi.stubEnv('VITE_DEMO', '1'); localStorage.setItem(LOADING_STYLE_KEY, 'proposed'); };

beforeEach(() => {
  localStorage.clear();
  h.fake = createFakeSupabase();
  h.lists = null;
  h.signed = { signedUrl: 'data:image/png;base64,AAAA', loading: false, failure: null, retry: vi.fn() };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('the switch', () => {
  it('outside the demo it is always "current", whatever is stored', () => {
    localStorage.setItem(LOADING_STYLE_KEY, 'proposed');
    expect(renderHook(() => useLoadingStyle()).result.current).toBe('current');
  });

  it('in the demo it follows the preview control, live', () => {
    vi.stubEnv('VITE_DEMO', '1');
    const { result } = renderHook(() => useLoadingStyle());
    expect(result.current).toBe('current');
    act(() => { localStorage.setItem(LOADING_STYLE_KEY, 'proposed'); window.dispatchEvent(new Event(LOADING_STYLE_EVENT)); });
    expect(result.current).toBe('proposed');
  });

  it('simulated delays and the control live only in the demo client; the app never imports them', () => {
    const demoClient = readFileSync('src/demo/demoClient.ts', 'utf8');
    expect(demoClient).toMatch(/installLoadingPreview\(\);/);
    expect(demoClient).toMatch(/latencyMs: requestLatency/);
    const vite = readFileSync('vite.config.ts', 'utf8');
    expect(vite).toMatch(/mode === "demo"\s*\? \[\{ find: \/\^@\\\/integrations\\\/supabase\\\/client\$\/, replacement: path\.resolve\(__dirname, "\.\/src\/demo\/demoClient\.ts"\) \}\]/);
    const importers = execSync("grep -rl \"demo/loadingPreview\\|from './loadingPreview'\" src || true").toString().trim().split('\n').filter(Boolean);
    expect(importers).toEqual(['src/demo/demoClient.ts']);
    expect(readFileSync('src/lib/loadingStyle.ts', 'utf8')).toMatch(/import\.meta\.env\.VITE_DEMO === '1' \? useDemoLoadingStyle\(\) : 'current'/);
  });
});

describe('photos', () => {
  it('current: a spinner until the photo loads (unchanged)', () => {
    wrap(<StorageImage value="custom-list-images/a.jpg" alt="Wine" />);
    expect(screen.getByTestId('photo-loading')).toBeTruthy();
    expect(screen.queryByTestId('photo-placeholder')).toBeNull();
  });

  it('proposed: reserved space with a neutral placeholder, then a ~180 ms fade once it really loads (none under Reduce Motion)', () => {
    proposed();
    wrap(<div style={{ width: 100, height: 100 }}><StorageImage value="custom-list-images/a.jpg" alt="Wine" /></div>);
    expect(screen.getByTestId('photo-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('photo-loading')).toBeNull();
    const img = screen.getByAltText('Wine');
    expect(img.className).toMatch(/opacity-0/);
    expect(img.className).toMatch(/duration-\[180ms\]/);
    expect(img.className).toMatch(/motion-reduce:transition-none/);
    fireEvent.load(img);
    expect(img.className).toMatch(/opacity-100/);
    expect(screen.queryByTestId('photo-placeholder')).toBeNull();
  });

  it('proposed: the existing "Photo unavailable" + Retry stays', () => {
    proposed();
    h.signed = { signedUrl: null, loading: false, failure: new Error('x'), retry: vi.fn() };
    wrap(<StorageImage value="custom-list-images/a.jpg" alt="Wine" />);
    expect(screen.getByText('Photo unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading photo' }));
    expect(h.signed.retry).toHaveBeenCalled();
  });
});

describe('saving and uploading', () => {
  const shell = (props: { saving?: boolean; savingStatus?: { label: string; progress?: number } }) => wrap(
    <EditorShell open onClose={vi.fn()} title="Add to Wines" saveLabel="Add" onSave={vi.fn()} dirty={false} {...props}><p>fields</p></EditorShell>,
  );

  it('current: the save button keeps its spinner (unchanged)', () => {
    shell({ saving: true });
    expect(screen.getByTestId('editor-save').textContent).toBe('Add');
    expect(screen.queryByTestId('save-progress')).toBeNull();
  });

  it('proposed: "Saving…" on the button and an indeterminate bar in the editor while nothing measurable is known', () => {
    proposed();
    shell({ saving: true });
    expect(screen.getByTestId('editor-save').textContent).toBe('Saving…');
    const status = screen.getByTestId('save-progress');
    expect(status.textContent).toContain('Saving…');
    expect(status.querySelector('[data-indeterminate]')!.className).toMatch(/motion-reduce:animate-none/);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('proposed: real photo progress, "Uploading 2 of 4"', () => {
    proposed();
    shell({ saving: true, savingStatus: { label: 'Uploading 2 of 4', progress: 0.25 } });
    const bar = screen.getByRole('progressbar', { name: 'Uploading 2 of 4' });
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
  });

  it('upload progress reports only what has finished, including failures, and never runs ahead', async () => {
    h.fake.state.uploadPlan = [undefined, 'rejected'] as never; // 1st and 3rd store, 2nd is refused
    const seen: [number, number][] = [];
    const files = [1, 2, 3].map((i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
    const r = await uploadCustomListPhotos('user-1', 'item-1', files, { onProgress: (f, t) => seen.push([f, t]) });
    expect(seen).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
    expect(r).toMatchObject({ uploaded: 2, failed: 1 });
  });

  it('the list-item editor feeds that progress to the editor and says "Saving…" otherwise', () => {
    const src = readFileSync('src/components/lists/AddCustomListItemDialog.tsx', 'utf8');
    expect(src).toMatch(/label: `Uploading \$\{upload\.finished \+ 1\} of \$\{upload\.total\}`, progress: upload\.finished \/ upload\.total/);
    expect(src.match(/photoProgress\)/g)?.length).toBe(4); // new + edit, own + shared lists
  });
});

describe('failures are never empty lists', () => {
  it('current: a failed load of your lists looks like having none (what the preview contrasts)', async () => {
    h.lists = { data: null, error: { message: 'offline' } };
    wrap(<MyLists />);
    await waitFor(() => expect(screen.getByText('Surprise me')).toBeTruthy());
    expect(screen.queryByTestId('load-failure')).toBeNull();
  });

  it('proposed: the same failure is an error with a retry', async () => {
    proposed();
    h.lists = { data: null, error: { message: 'offline' } };
    wrap(<MyLists />);
    expect(await screen.findByTestId('load-failure')).toBeTruthy();
    expect(screen.getByText('Couldn’t load your lists')).toBeTruthy();
    expect(screen.queryByText('Surprise me')).toBeNull();
    h.lists = { data: [], error: null };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('load-failure')).toBeNull());
  });

  it('proposed: while lists load, rows shaped like the content (no page spinner)', () => {
    proposed();
    h.lists = 'pending';
    wrap(<MyLists />);
    expect(screen.getByTestId('rows-skeleton')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lists' })).toBeTruthy(); // the header stays
  });

  it('offline vs other failures, and the stale-content notice', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const retry = vi.fn();
    const r = wrap(<LoadFailure what="this list" onRetry={retry} />);
    expect(screen.getByText('You’re offline')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
    r.unmount();
    online.mockReturnValue(true);
    wrap(<><LoadFailure what="this list" onRetry={retry} /><StaleNotice onRetry={retry} /></>);
    expect(screen.getByText('Couldn’t load this list')).toBeTruthy();
    expect(screen.getByText('Couldn’t refresh. Showing what’s already loaded.')).toBeTruthy();
  });
});

describe('account isolation and guest content', () => {
  it('AccountBoundary still clears every cached query on an account change (unchanged)', () => {
    const src = readFileSync('src/components/layout/AccountBoundary.tsx', 'utf8');
    expect(src).toMatch(/void queryClient\.cancelQueries\(\);\s*queryClient\.clear\(\);\s*clearSignedUrlCache\(\);/);
  });

  it('no persistent query cache was added', () => {
    expect(execSync("grep -rl 'persistQueryClient\\|createSyncStoragePersister\\|PersistQueryClientProvider' src || true").toString().trim()).toBe('');
  });

  it('proposed: a guest list whose refresh fails shows the failure, never the earlier guest content', () => {
    const src = readFileSync('src/pages/Guest.tsx', 'utf8');
    expect(src).toMatch(/if \(proposed && list\.isError && !\(list\.error instanceof GuestUnavailableError\)\) \{\s*return <Shell><LoadFailure/);
  });
});
