/**
 * CP21B session recovery: the launch session check can answer at once, slowly, with a returned error,
 * by rejecting, or never. A failure is not a sign-out: nothing is signed out or discarded, loading stays
 * on (so nothing private renders), and a recovery screen with Try again replaces the app until the check
 * succeeds. Valid late answers are accepted; stale failures never override them.
 */
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: string, session: unknown) => void;
const sb = vi.hoisted(() => ({
  listeners: [] as Listener[],
  getSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: {
    onAuthStateChange: (cb: Listener) => { sb.listeners.push(cb); return { data: { subscription: { unsubscribe() { sb.listeners = sb.listeners.filter((l) => l !== cb); } } } }; },
    getSession: (...a: unknown[]) => sb.getSession(...a),
    signOut: (...a: unknown[]) => sb.signOut(...a),
  } },
}));

import { AuthProvider, SESSION_STALL_MS, useAuth } from '@/contexts/AuthContext';
import { SessionGate } from '@/components/auth/SessionGate';

const me = { user: { id: 'me' }, access_token: 't' };
const answer = (session: unknown, error: unknown = null) => Promise.resolve({ data: { session }, error });
function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const emit = (event: string, session: unknown) => act(() => { sb.listeners.forEach((l) => l(event, session)); });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const hook = () => renderHook(() => useAuth(), { wrapper: AuthProvider });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  sb.listeners = [];
  sb.getSession.mockReset();
  sb.signOut.mockReset();
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the launch session check', () => {
  it.each([null, me])('ignores superseded answers including %j before the retry resolves', async (old) => {
    const first = deferred<unknown>(), second = deferred<unknown>();
    sb.getSession.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = hook();
    await advance(SESSION_STALL_MS);
    act(() => result.current.retrySessionCheck());
    first.resolve({ data: { session: old } });
    emit('INITIAL_SESSION', me);
    await flush();
    expect(result.current.sessionCheck).toBe('checking');
    emit('SIGNED_IN', { user: { id: 'new' } });
    second.resolve({ data: { session: null } });
    await flush();
    expect(result.current.user?.id).toBe('new');
  });
  it('immediate answer, signed in', async () => {
    sb.getSession.mockReturnValue(answer(me));
    const { result } = hook();
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', loading: false, user: { id: 'me' } });
  });

  it('genuinely signed out: ready, no user (not a failure)', async () => {
    sb.getSession.mockReturnValue(answer(null));
    const { result } = hook();
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', loading: false, user: null });
  });

  it('slow answer (2.5 s): stays checking, then ready - no recovery screen', async () => {
    const d = deferred<unknown>();
    sb.getSession.mockReturnValue(d.promise);
    const { result } = hook();
    await advance(2500);
    expect(result.current.sessionCheck).toBe('checking');
    d.resolve({ data: { session: me }, error: null });
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: { id: 'me' } });
  });

  it('returned error (e.g. refresh failed offline): failed, still loading, not signed out', async () => {
    localStorage.setItem('sb-afiyeat-auth-token', 'stored');
    sb.getSession.mockReturnValue(answer(null, new Error('Failed to fetch')));
    const { result } = hook();
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'failed', loading: true, user: null });
    expect(sb.signOut).not.toHaveBeenCalled();
    expect(localStorage.getItem('sb-afiyeat-auth-token')).toBe('stored'); // stored credentials kept
  });

  it('rejected promise: failed; Retry asks again and a success restores the session', async () => {
    sb.getSession.mockReturnValueOnce(Promise.reject(new Error('offline'))).mockReturnValueOnce(answer(me));
    const { result } = hook();
    await flush();
    expect(result.current.sessionCheck).toBe('failed');
    act(() => result.current.retrySessionCheck());
    expect(result.current.sessionCheck).toBe('checking');
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: { id: 'me' } });
    expect(sb.getSession).toHaveBeenCalledTimes(2);
  });

  it('a getSession that throws synchronously is a failure too', async () => {
    sb.getSession.mockImplementation(() => { throw new Error('storage unavailable'); });
    const { result } = hook();
    await flush();
    expect(result.current.sessionCheck).toBe('failed');
  });

  it('indefinitely pending: stalled after the limit; a valid late answer is still accepted', async () => {
    const d = deferred<unknown>();
    sb.getSession.mockReturnValue(d.promise);
    const { result } = hook();
    await advance(SESSION_STALL_MS - 1);
    expect(result.current.sessionCheck).toBe('checking');
    await advance(1);
    expect(result.current).toMatchObject({ sessionCheck: 'stalled', loading: true, user: null });
    d.resolve({ data: { session: me }, error: null });
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: { id: 'me' } });
  });

  it('a late failure from an earlier attempt never overrides a later success', async () => {
    const first = deferred<unknown>();
    sb.getSession.mockReturnValueOnce(first.promise).mockReturnValueOnce(answer(me));
    const { result } = hook();
    await advance(SESSION_STALL_MS);
    act(() => result.current.retrySessionCheck());
    await flush();
    expect(result.current.sessionCheck).toBe('ready');
    first.reject(new Error('timed out'));
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: { id: 'me' } });
  });

  it('a stale failure from an earlier attempt does not mark a newer, still-running retry as failed', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    sb.getSession.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = hook();
    await advance(SESSION_STALL_MS);
    act(() => result.current.retrySessionCheck());
    first.reject(new Error('timed out'));
    await flush();
    expect(result.current.sessionCheck).toBe('checking');
    second.resolve({ data: { session: null }, error: null });
    await flush();
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: null });
  });

  it('an empty INITIAL_SESSION event does not count as signed out, but a later refreshed session is accepted', async () => {
    sb.getSession.mockReturnValue(answer(null, new Error('Failed to fetch')));
    const { result } = hook();
    emit('INITIAL_SESSION', null);
    await flush();
    expect(result.current.sessionCheck).toBe('failed');
    emit('TOKEN_REFRESHED', me); // the connection came back and auto-refresh succeeded
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: { id: 'me' } });
  });

  it('a real sign-out event is still honoured', async () => {
    sb.getSession.mockReturnValue(answer(me));
    const { result } = hook();
    await flush();
    emit('SIGNED_OUT', null);
    expect(result.current).toMatchObject({ sessionCheck: 'ready', user: null });
  });
});

describe('the recovery screen', () => {
  function Where() { return <p data-testid="private">{useLocation().pathname}</p>; }
  const app = (path = '/lists/abc') => render(
    <AuthProvider><MemoryRouter initialEntries={[path]}>
      <SessionGate><Routes><Route path="*" element={<Where />} /></Routes></SessionGate>
    </MemoryRouter></AuthProvider>,
  );

  it('replaces the app (no private content) on failure; Try again keeps it up while asking, then opens the deep link', async () => {
    const retry = deferred<unknown>();
    sb.getSession.mockReturnValueOnce(answer(null, new Error('Failed to fetch'))).mockReturnValueOnce(retry.promise);
    app();
    await flush();
    expect(screen.getByTestId('session-recovery')).toBeTruthy();
    expect(screen.queryByTestId('private')).toBeNull();
    expect(screen.getByText('Can’t reach Afiyeat right now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    await flush();
    expect(screen.getByRole('button', { name: /trying/i })).toHaveProperty('disabled', true);
    expect(screen.queryByTestId('private')).toBeNull(); // no flash of the app while asking
    retry.resolve({ data: { session: me }, error: null });
    await flush();
    expect(screen.queryByTestId('session-recovery')).toBeNull();
    expect(screen.getByTestId('private').textContent).toBe('/lists/abc'); // the link that opened the app
    expect(sb.signOut).not.toHaveBeenCalled();
  });

  it('a check that never answers shows the recovery screen after the limit, never a blank page', async () => {
    sb.getSession.mockReturnValue(new Promise(() => {}));
    app();
    await advance(SESSION_STALL_MS);
    expect(screen.getByTestId('session-recovery')).toBeTruthy();
    expect(screen.getByText(/taking longer than usual/)).toBeTruthy();
  });

  it('offline wording when the phone reports no connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    sb.getSession.mockReturnValue(Promise.reject(new Error('offline')));
    app();
    await flush();
    expect(screen.getByText('You’re offline')).toBeTruthy();
  });

  it('a failed retry stays on the recovery screen', async () => {
    sb.getSession.mockReturnValue(Promise.reject(new Error('offline')));
    app();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    await flush();
    expect(screen.getByTestId('session-recovery')).toBeTruthy();
    expect(screen.getByRole('button', { name: /try again/i })).toHaveProperty('disabled', false);
  });
});

describe('where the gate sits', () => {
  it('inside the router, after the link and notification routers and around account setup', () => {
    const src = readFileSync('src/App.tsx', 'utf8');
    const at = (s: string) => src.indexOf(s);
    expect(at('<NativeLinkRouter />')).toBeGreaterThan(at('<Router>'));
    expect(at('<NotificationTapRouter />')).toBeLessThan(at('<SessionGate>'));
    expect(at('<SessionGate>')).toBeLessThan(at('<AccountBoundary>'));
    expect(at('<AccountSetupGate>')).toBeLessThan(at('</SessionGate>'));
    expect(at('</SessionGate>')).toBeLessThan(at('</Router>'));
  });

  it('the native shell uses one dynamic launch colour everywhere, with no static colours left', () => {
    const color = JSON.parse(readFileSync('ios/App/App/Assets.xcassets/LaunchBackground.colorset/Contents.json', 'utf8'));
    const hexes = color.colors.map((c: { color: { components: Record<string, string> } }) => ['red', 'green', 'blue'].map((k) => c.color.components[k].slice(2)).join(''));
    expect(hexes).toEqual(['FCFAF5', '121412']);
    expect(color.colors[1].appearances).toEqual([{ appearance: 'luminosity', value: 'dark' }]);
    const board = readFileSync('ios/App/App/Base.lproj/LaunchScreen.storyboard', 'utf8');
    expect(board).toMatch(/<color key="backgroundColor" name="LaunchBackground"\/>/);
    expect(board).not.toMatch(/imageView|image="Splash"|systemBackgroundColor/);
    const bridge = readFileSync('ios/App/App/AfiyeatNativeAuth.swift', 'utf8');
    expect(bridge).toMatch(/registerPluginInstance\(AfiyeatAuthPlugin\(\)\)/);
    expect(bridge).toMatch(/webView\?\.scrollView\.backgroundColor = background/);
    expect(readFileSync('ios/App/App/AppDelegate.swift', 'utf8')).toMatch(/window\?\.backgroundColor = UIColor\(named: "LaunchBackground"\)/);
    const config = readFileSync('capacitor.config.ts', 'utf8');
    expect(config).not.toMatch(/backgroundColor\s*:/);
    expect(config).toMatch(/launchAutoHide: false/);
  });
});
