/**
 * CP21 opening reveal: no logo when the app is ready at once, an opacity-only reveal (~180 ms) when it
 * isn't, leaving as soon as the session check is done (no minimum time), once per cold launch, Reduce
 * Motion, a failsafe for hung checks, the same background as the native launch screen, on in the iPhone
 * app (CP21B) and off on the website, and the preview controls staying out of production.
 * Session failures and the recovery screen: tests/sessionRecovery.test.tsx.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: { user: null as { id: string } | null, loading: true, sessionCheck: undefined as string | undefined },
  hide: vi.fn(), reduce: false, native: false,
}));
vi.mock('@/contexts/AuthContext', async (orig) => {
  const real = await orig<typeof import('@/contexts/AuthContext')>();
  return { ...real, useAuth: () => ({ ...h.auth, sessionCheck: h.auth.sessionCheck ?? (h.auth.loading ? 'checking' : 'ready') }) };
});
vi.mock('@/lib/native', async (orig) => ({ ...(await orig<typeof import('@/lib/native')>()), hideSplashScreen: h.hide, isNative: () => h.native }));

import { EXIT_MS, LaunchReveal, launchRevealEnabled, MAX_HOLD_MS, REVEAL_MS, SKIP_LOGO_MS, __resetLaunchForTests } from '@/components/layout/LaunchReveal';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  __resetLaunchForTests();
  h.auth = { user: null, loading: true, sessionCheck: undefined };
  h.native = false;
  h.hide.mockReset();
  h.reduce = false;
  vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({
    matches: /reduced-motion/.test(q) ? h.reduce : false, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }) as MediaQueryList);
  document.documentElement.classList.remove('dark');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const overlay = () => screen.queryByTestId('launch-reveal');
const logoOpacity = () => (screen.getByTestId('launch-logo') as HTMLElement).style.opacity;
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('the opening reveal', () => {
  it('ready almost at once: no logo at all, and nothing held back', () => {
    const r = render(<LaunchReveal />);
    expect(overlay()?.getAttribute('data-stage')).toBe('blank');
    expect(logoOpacity()).toBe('0');
    advance(SKIP_LOGO_MS - 50);
    h.auth = { user: { id: 'me' }, loading: false, sessionCheck: undefined };
    r.rerender(<LaunchReveal />);
    expect(overlay()).toBeNull(); // gone at once, no fade to wait for
  });

  it('not ready: the logo fades in (opacity only, ~180 ms), then leaves with a short fade once ready', () => {
    const r = render(<LaunchReveal />);
    advance(SKIP_LOGO_MS + 20);
    expect(overlay()?.getAttribute('data-stage')).toBe('logo');
    const logo = screen.getByTestId('launch-logo') as HTMLElement;
    expect(logo.style.transition).toBe(`opacity ${REVEAL_MS}ms ease-out`);
    expect(logo.style.transform).toBe('');
    expect(logoOpacity()).toBe('1');
    h.auth = { user: { id: 'me' }, loading: false, sessionCheck: undefined };
    r.rerender(<LaunchReveal />);
    expect(overlay()?.getAttribute('data-stage')).toBe('leaving');
    expect((overlay() as HTMLElement).style.opacity).toBe('0');
    expect((overlay() as HTMLElement).style.pointerEvents).toBe('none'); // the app is usable underneath
    advance(EXIT_MS);
    expect(overlay()).toBeNull();
  });

  it('only the original logo and wordmark, centred, on the launch screen colour (light and dark)', () => {
    render(<LaunchReveal />);
    const el = overlay() as HTMLElement;
    expect(el.style.backgroundColor).toBe('rgb(252, 250, 245)');
    expect(el.className).toMatch(/items-center justify-center/);
    expect(el.querySelectorAll('img')).toHaveLength(1);
    expect(screen.getByText('Afiyeat').className).toMatch(/font-wordmark/);
    expect(el.innerHTML).not.toMatch(/gradient|animate-|rotate|scale/);
  });

  it('dark appearance: #121412', () => {
    document.documentElement.classList.add('dark');
    render(<LaunchReveal />);
    expect((overlay() as HTMLElement).style.backgroundColor).toBe('rgb(18, 20, 18)');
  });

  it('Reduce Motion: no fades - the logo appears and the overlay leaves at once', () => {
    h.reduce = true;
    const r = render(<LaunchReveal />);
    advance(SKIP_LOGO_MS + 20);
    expect(screen.getByTestId('launch-logo').style.transition).toBe('none');
    expect(logoOpacity()).toBe('1');
    h.auth = { user: null, loading: false, sessionCheck: undefined };
    r.rerender(<LaunchReveal />);
    expect(overlay()).toBeNull();
  });

  it('hands over from the native launch screen once its own first frame is on screen (two frames), not when the app is ready', () => {
    render(<LaunchReveal />);
    expect(h.hide).not.toHaveBeenCalled();
    advance(17); // first frame: rendered
    expect(h.hide).not.toHaveBeenCalled();
    advance(17); // second frame: painted
    expect(h.hide).toHaveBeenCalledTimes(1);
  });

  it('a stalled or failed session check uncovers the recovery screen instead of holding the logo', () => {
    for (const check of ['stalled', 'failed']) {
      __resetLaunchForTests();
      const r = render(<LaunchReveal />);
      advance(SKIP_LOGO_MS + 20);
      expect(overlay()?.getAttribute('data-stage')).toBe('logo');
      h.auth = { user: null, loading: true, sessionCheck: check };
      r.rerender(<LaunchReveal />);
      advance(EXIT_MS);
      expect(overlay()).toBeNull();
      r.unmount();
      h.auth = { user: null, loading: true, sessionCheck: undefined };
    }
  });

  it('a session check that never finishes can\'t strand anyone on the logo', () => {
    render(<LaunchReveal />);
    advance(MAX_HOLD_MS - 1);
    expect(overlay()).not.toBeNull();
    advance(1);
    expect(overlay()).toBeNull();
  });

  it('plays once per cold launch: tab switches, sign-in and remounts never replay it', () => {
    const r = render(<LaunchReveal />);
    h.auth = { user: null, loading: false, sessionCheck: undefined };
    r.rerender(<LaunchReveal />);
    expect(overlay()).toBeNull();
    r.unmount();
    h.auth = { user: { id: 'me' }, loading: true, sessionCheck: undefined }; // e.g. signing in
    render(<LaunchReveal />);
    expect(overlay()).toBeNull();
  });
});

describe('where the app opens', () => {
  function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
  it('in the launch preview "/" opens Explore signed in and Afiyeat Picks signed out, as on iPhone', async () => {
    vi.useRealTimers();
    vi.stubEnv('VITE_DEMO', '1');
    localStorage.setItem('afiyeat-demo-launch-preview', '1');
    const { default: Index } = await import('@/pages/Index');
    const open = () => render(
      <HelmetProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<Index />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>
      </QueryClientProvider></HelmetProvider>,
    );
    h.auth = { user: { id: 'me' }, loading: false, sessionCheck: undefined };
    let r = open();
    expect(screen.getByTestId('where').textContent).toBe('/explore');
    r.unmount();
    h.auth = { user: null, loading: false, sessionCheck: undefined };
    r = open();
    expect(screen.getByTestId('where').textContent).toBe('/picks');
    r.unmount();
    localStorage.removeItem('afiyeat-demo-launch-preview');
  });
});

describe('where the reveal runs', () => {
  it('on in the iPhone app; off on the website; the demo only with its preview on', () => {
    h.native = true;
    expect(launchRevealEnabled()).toBe(true);
    h.native = false;
    expect(launchRevealEnabled()).toBe(false);
    localStorage.setItem('afiyeat-demo-launch-preview', '1');
    expect(launchRevealEnabled()).toBe(false);
    vi.stubEnv('VITE_DEMO', '1');
    expect(launchRevealEnabled()).toBe(true);
    localStorage.removeItem('afiyeat-demo-launch-preview');
    expect(launchRevealEnabled()).toBe(false);
    expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/if \(launchRevealEnabled\(\)\) return <LaunchReveal \/>;\s*return <SplashUntilReady \/>;/);
  });

  it('only the demo client imports the launch preview controls and simulations', () => {
    const importers = execSync("grep -rl \"demo/launchPreview\\|from './launchPreview'\" src || true").toString().trim().split('\n').filter(Boolean);
    expect(importers).toEqual(['src/demo/demoClient.ts']);
  });
});
