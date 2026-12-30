/**
 * CP16B: the approved visual identity is the production design.
 *
 * - Tokens: forest / ink / paper / beige, a designed dark palette, nothing left of the chili-red theme,
 *   and every important text pair WCAG AA - measured from the HSL values actually in index.css.
 * - Typography: Host Grotesk for the app (bundled, latin + latin-ext, OFL), Poppins kept for sign-in,
 *   sign-up, account setup and the wordmark (the homepage moved to Host Grotesk in CP19).
 * - Green interaction: selected tabs, statuses, chips and view toggles use the brand green, not black.
 * - System appearance: dark mode follows prefers-color-scheme, live; iOS text size scales rem, capped.
 * - Lists hub: grid (default) or rows, remembered on this device; both show every list and Surprise Me.
 * - The CP16A comparison preview (switcher, scoped tokens, Satoshi, EB Garamond) is gone.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ lists: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string): unknown => {
    const result = () => ({ data: table === 'custom_lists' ? h.lists : [], error: null, count: 0 });
    const proxy: unknown = new Proxy(() => {}, {
      get: (_t, prop) => (prop === 'then' ? (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res) : () => proxy),
      apply: () => proxy,
    });
    return proxy;
  };
  return { supabase: { from: (t: string) => chain(t), rpc: async () => ({ data: null, error: null }), storage: { from: () => ({}) } } };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner' }, loading: false }) }));
vi.mock('@/hooks/useMyShareIdentity', () => ({ useMyShareIdentity: () => ({ referralCode: null, isPrivate: false }) }));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [] }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/lists/AddItemDialog', () => ({ AddItemDialog: () => null }));
vi.mock('@/components/discovery/CommunityListsBrowser', () => ({ CommunityListsBrowser: () => null }));

import { buttonVariants } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Chip, StatusSegments } from '@/components/lists/v2/ListControls';
import { ListViewToggle } from '@/components/shared/ListViewToggle';
import { useAuthTypography } from '@/design/useAuthTypography';
import { DEFAULT_HUB_VIEW, HUB_VIEW_KEY, readHubView, writeHubView } from '@/lib/hubView';
import { MAX_TEXT_SCALE, __resetAppearanceForTests, applyTextScale, dynamicTypeScale, startAppearance } from '@/lib/appearance';
import MyLists from '@/pages/MyLists';

const root = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((e) => {
  const p = path.join(dir, e);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const css = read('src/index.css');

/** The custom properties declared in one block of index.css, with var() references resolved. */
function tokens(selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`  ${selector} {`);
  const body = css.slice(start, css.indexOf('\n  }', start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  if (selector === '.dark') return { ...tokens(':root'), ...out };
  const resolve = (v: string): string => v.replace(/var\(--([\w-]+)\)/g, (_m, k) => resolve(out[k] ?? ''));
  for (const k of Object.keys(out)) out[k] = resolve(out[k]);
  return out;
}
const light = tokens(':root');
const dark = tokens('.dark');

function hslToRgb(v: string): [number, number, number] {
  const [hh, ss, ll] = v.replace(/%/g, '').split(/\s+/).map(Number);
  const s = ss / 100, l = ll / 100;
  const k = (n: number) => (n + hh / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255)) as [number, number, number];
}
const lum = ([r, g, b]: number[]) => {
  const c = [r, g, b].map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(hslToRgb(a)), lum(hslToRgb(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = (v: string) => `#${hslToRgb(v).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

describe('production design tokens', () => {
  it('use the approved palette: forest #194B38, ink #191B18, paper #FCFAF5, beige #F3EFE5', () => {
    expect(hex(light.forest)).toBe('#194B38');
    expect(hex(light.ink)).toBe('#191B18');
    expect(hex(light.paper)).toBe('#FCFAF5');
    expect(hex(light.beige)).toBe('#F3EFE5');
    expect(light.primary).toBe(light.forest);
    expect(light.ring).toBe(light.forest);
    expect(light.background).toBe(light.paper);
    expect(light.foreground).toBe(light.ink);
  });

  it('no longer carry the chili-red, burnt-orange or mustard theme', () => {
    for (const old of ['10 75% 45%', '25 85% 55%', '45 85% 55%', '45 80% 50%']) expect(css).not.toContain(old);
    expect(read('index.html')).not.toContain('#F7F5F3');
  });

  it('dark mode is designed, not inverted: a lighter sage green on a warm near-black', () => {
    expect(hex(dark.background)).toBe('#121412');
    expect(hex(dark.primary)).toBe('#8FC7A6');
    expect(dark.primary).not.toBe(light.primary);
    expect(css).toMatch(/\.dark \{[\s\S]*?color-scheme: dark;/);
  });

  const pairs: [string, string, string, number][] = [
    ['text on background', 'foreground', 'background', 4.5],
    ['text on cards and sheets', 'card-foreground', 'card', 4.5],
    ['secondary text on background', 'muted-foreground', 'background', 4.5],
    ['secondary text on quiet surfaces', 'muted-foreground', 'muted', 4.5],
    ['text on filled green buttons', 'primary-foreground', 'primary', 4.5],
    ['green text and selected tabs on cards', 'primary', 'card', 4.5],
    ['green on the background', 'primary', 'background', 4.5],
    ['green on the green tint', 'accent-foreground', 'accent', 4.5],
    ['errors on the background', 'destructive', 'background', 4.5],
    ['text on destructive buttons', 'destructive-foreground', 'destructive', 4.5],
    ['warnings on their surface', 'warning', 'warning-surface', 4.5],
    ['success on its surface', 'success', 'success-surface', 4.5],
    ['ratings (star) on cards', 'star', 'card', 3],
    ['field outlines', 'input', 'background', 3],
  ];
  it.each(pairs)('light: %s meets WCAG AA', (_n, fg, bg, need) => {
    expect(contrast(light[fg], light[bg])).toBeGreaterThanOrEqual(need);
  });
  it.each(pairs)('dark: %s meets WCAG AA', (_n, fg, bg, need) => {
    expect(contrast(dark[fg], dark[bg])).toBeGreaterThanOrEqual(need);
  });

  it('cards and buttons are flat; sheets and menus keep a soft shadow', () => {
    expect(light['elev-sm']).toBe('none');
    expect(light.elev).toBe('none');
    expect(light['elev-lg']).not.toBe('none');
  });
});

describe('typography', () => {
  it('the app uses Host Grotesk, bundled locally (latin + latin-ext), with system fallbacks', () => {
    expect(light['font-sans']).toMatch(/^'Host Grotesk Variable', -apple-system, BlinkMacSystemFont/);
    expect(css).toContain('@import "@fontsource-variable/host-grotesk/wght.css";');
    const files = readdirSync(path.join(root, 'node_modules/@fontsource-variable/host-grotesk/files'));
    expect(files).toEqual(expect.arrayContaining(['host-grotesk-latin-wght-normal.woff2', 'host-grotesk-latin-ext-wght-normal.woff2']));
    expect(JSON.parse(read('node_modules/@fontsource-variable/host-grotesk/package.json')).license).toBe('OFL-1.1');
    expect(read('docs/design/cp16/licenses/HostGrotesk-OFL.txt')).toMatch(/SIL Open Font License, Version 1\.1/);
  });

  it('no font is fetched from the network', () => {
    for (const f of ['index.html', 'src/index.css']) expect(read(f)).not.toMatch(/fonts\.googleapis|fonts\.gstatic|fontshare|use\.typekit/);
  });

  it('the latin face is preloaded from index.html at build time, and nothing waits for it', () => {
    const vite = read('vite.config.ts');
    expect(vite).toMatch(/rel: "preload", as: "font", type: "font\/woff2"/);
    expect(vite).toMatch(/host-grotesk-latin-wght-normal/);
    expect(read('src/main.tsx')).toMatch(/startAppearance\(\);\s*render\(\);/);
  });

  function Probe() { useAuthTypography(); return null; }
  it('sign-in, sign-up and account setup keep Poppins (also in their dialogs); the CP19 homepage uses Host Grotesk', () => {
    expect(light['font-auth']).toMatch(/^'Poppins'/);
    expect(css).toMatch(/html\.auth-typography \{\s*--font-sans: var\(--font-auth\);/);
    for (const f of ['src/pages/Auth.tsx', 'src/components/auth/AccountSetupGate.tsx', 'src/pages/AuthCallback.tsx']) {
      expect(read(f), f).toMatch(/useAuthTypography\(\);/);
    }
    expect(read('src/pages/Index.tsx')).not.toMatch(/useAuthTypography/);
    const { unmount } = render(<Probe />);
    expect(document.documentElement.classList.contains('auth-typography')).toBe(true);
    unmount();
    expect(document.documentElement.classList.contains('auth-typography')).toBe(false);
  });

  it('the official Apple and Google buttons keep their size, colours and corner radius', () => {
    const src = read('src/components/auth/SocialSignInButtons.tsx');
    expect(src).toContain('flex h-11 w-full min-w-[140px] items-center justify-center rounded-[14px] px-4 font-medium');
    expect(src).toContain("'gap-1.5 bg-black text-white'");
    expect(src).toContain("'gap-3 border border-[#747775] bg-white text-[#1F1F1F]'");
  });

  it('the wordmark beside the logo stays Poppins', () => {
    expect(read('src/components/layout/Navbar.tsx')).toMatch(/className="font-wordmark[^"]*">Afiyeat</);
    expect(css).toMatch(/\.font-wordmark\s*\{ font-family: var\(--font-auth\); \}/);
  });
});

describe('green interaction states', () => {
  it('selected status segments are green; idle ones are neutral', () => {
    render(<StatusSegments segments={[{ id: 'a', label: 'Want to Try', count: 3 }, { id: 'b', label: 'Tried', count: 1 }]} value="a" onChange={() => undefined} />);
    const [on, off] = screen.getAllByRole('tab');
    expect(on.className).toContain('text-primary');
    expect(off.className).not.toContain('text-primary');
    expect(on.className).not.toMatch(/bg-foreground/);
  });

  it('a selected category chip is filled green, never black', () => {
    render(<><Chip active onClick={() => undefined}>Red</Chip><Chip active={false} onClick={() => undefined}>White</Chip></>);
    const [on, off] = screen.getAllByRole('button');
    expect(on.className).toContain('bg-primary');
    expect(on.className).toContain('text-primary-foreground');
    expect(off.className).not.toContain('bg-primary');
  });

  it('tabs and view toggles mark the selected one in green', () => {
    render(
      <>
        <Tabs value="a"><TabsList><TabsTrigger value="a">Mine</TabsTrigger><TabsTrigger value="b">Shared</TabsTrigger></TabsList></Tabs>
        <ListViewToggle value="grid" onChange={() => undefined} />
      </>,
    );
    expect(screen.getByRole('tab', { name: 'Mine' }).className).toMatch(/data-\[state=active\]:text-primary/);
    expect(screen.getByRole('button', { name: 'Grid view' }).className).toContain('text-primary');
    expect(screen.getByRole('button', { name: 'List view' }).className).not.toContain('text-primary');
  });

  it('every button size is at least 44 pt tall; filled buttons are green', () => {
    expect(buttonVariants()).toMatch(/\bh-11\b/);
    expect(buttonVariants({ size: 'sm' })).toMatch(/\bh-11\b/);
    expect(buttonVariants({ size: 'icon' })).toMatch(/\bh-11 w-11\b/);
    expect(buttonVariants()).toMatch(/\bbg-primary\b/);
  });

  it('nothing selected uses black (bg-foreground) any more', () => {
    const offenders = walk(path.join(root, 'src')).filter((f) => f.endsWith('.tsx') && !f.endsWith('Index.tsx'))
      .filter((f) => /active \? 'bg-foreground|bg-foreground text-background/.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f));
    expect(offenders).toEqual([]);
  });
});

describe('system appearance and text size', () => {
  let listeners: ((e: { matches: boolean }) => void)[] = [];
  let matches = false;
  beforeEach(() => {
    __resetAppearanceForTests();
    listeners = [];
    matches = false;
    document.documentElement.className = '';
    document.head.innerHTML = '<meta name="theme-color" content="#FCFAF5" />';
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() { return q.includes('dark') && matches; }, media: q,
      addEventListener: (_: string, f: (e: { matches: boolean }) => void) => listeners.push(f),
      removeEventListener: () => undefined,
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); document.documentElement.style.fontSize = ''; });

  it('starts dark when the system is dark, and follows a change while the app is open', () => {
    matches = true;
    startAppearance();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#121412');
    act(() => listeners.forEach((f) => f({ matches: false })));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#FCFAF5');
  });

  it('re-reads the appearance on returning from the background', () => {
    startAppearance();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    matches = true;
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('index.html paints the dark background before any script runs', () => {
    const html = read('index.html');
    expect(html).toMatch(/@media \(prefers-color-scheme: dark\) \{ html, body \{ background-color: #121412; \} \}/);
    expect(html).toContain('<meta name="color-scheme" content="light dark" />');
  });

  it('text size: no change where the platform has no Dynamic Type; iOS sizes are capped at 130%', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    expect(dynamicTypeScale()).toBe(1);
    expect(MAX_TEXT_SCALE).toBe(1.3);
    applyTextScale(1.3);
    expect(document.documentElement.style.fontSize).toBe('130%');
    applyTextScale(1);
    expect(document.documentElement.style.fontSize).toBe('');
  });

  it('the map and the status bar follow the appearance too', () => {
    expect(read('src/components/maps/PlaceMap.tsx')).toMatch(/map\.colorScheme = dark \?/);
    expect(read('src/lib/appearance.ts')).toMatch(/StatusBar\.setStyle\(\{ style: dark \? Style\.Dark : Style\.Light \}\)/);
  });
});

describe('the Lists hub: grid or rows', () => {
  const wrap = (ui: ReactNode) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/my-lists']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
  beforeEach(() => {
    localStorage.clear();
    h.lists = [{ id: 'l1', name: 'Wines', icon: '🍸', color: '#7B4FA0', visibility: 'profile', status_todo_label: 'Want to Try', status_done_label: 'Tried' }];
  });

  it('defaults to the familiar grid and is remembered on this device only', () => {
    expect(DEFAULT_HUB_VIEW).toBe('grid');
    expect(readHubView()).toBe('grid');
    writeHubView('list');
    expect(localStorage.getItem(HUB_VIEW_KEY)).toBe('list');
    expect(readHubView()).toBe('list');
    localStorage.setItem(HUB_VIEW_KEY, 'nonsense');
    expect(readHubView()).toBe('grid');
  });

  it('switches between grid and rows, keeping My Restaurants, Recipes, every list and Surprise Me', async () => {
    wrap(<MyLists />);
    expect(await screen.findByText('Wines')).toBeTruthy();
    expect(screen.getByTestId('lists-hub-grid')).toBeTruthy();
    for (const name of ['My Restaurants', 'Recipes', 'Surprise me']) expect(screen.getByText(name)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show lists as rows' }));
    expect(screen.getByTestId('lists-hub-list')).toBeTruthy();
    for (const name of ['My Restaurants', 'Recipes', 'Surprise me', 'Wines']) expect(screen.getByText(name)).toBeTruthy();
    expect(localStorage.getItem(HUB_VIEW_KEY)).toBe('list');
    fireEvent.click(screen.getByRole('button', { name: 'Show lists as a grid' }));
    expect(screen.getByTestId('lists-hub-grid')).toBeTruthy();
  });

  it('no database change: the preference is not written anywhere but localStorage', () => {
    expect(read('src/lib/hubView.ts')).not.toMatch(/supabase|from\(/);
    expect(walk(path.join(root, 'supabase/migrations')).some((f) => /hub_view|lists_hub/i.test(readFileSync(f, 'utf8')))).toBe(false);
  });
});

describe('the CP16A comparison preview is gone from the app', () => {
  it('no switcher, scoped tokens, design attribute or preview-only fonts', () => {
    for (const f of ['src/design/preview.tsx', 'src/design/tokens.css', 'src/design/design.ts', 'src/design/preview.disabled.ts']) expect(existsSync(path.join(root, f)), f).toBe(false);
    const src = walk(path.join(root, 'src')).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(src).not.toMatch(/data-design|useNewDesign|afiyeat-design-preview|Satoshi|EB Garamond|eb-garamond/);
    const pkg = read('package.json');
    expect(pkg).not.toContain('eb-garamond');
    expect(pkg).not.toMatch(/satoshi/i);
    expect(walk(path.join(root, 'public')).some((f) => /satoshi|garamond/i.test(f))).toBe(false);
  });
});
