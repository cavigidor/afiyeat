/**
 * CP23 motion system, production default (CP23B):
 * - navigation direction (push / back / tab / none) and one shared answer per location;
 * - on by default in every build, with no Current/Proposed switch left; the preview is demo-only;
 * - Web Animations only, cancelled on rapid repeats, nothing under Reduce Motion;
 * - lists: no motion on first render, refreshes or loads; only rows that newly appear; a filter swap is
 *   one brief fade of the (not remounted) list;
 * - the sliding indicator: placed without motion first, then slides; leaves its control as it found it;
 * - a new account's screen (remount) never animates in; a route change settles what was running.
 * The PM corrections (sheet privacy, completion semantics, live Reduce Motion) are in
 * motionCorrections.test.tsx; real-browser behaviour in scripts/motion/acceptance.mjs.
 */
import { readFileSync } from 'node:fs';
import { act, render, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ haptic: vi.fn() }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: h.haptic, hapticTap: vi.fn() }));

import { classifyNavigation, __resetNavigationForTests, enterScreen } from '@/lib/motion/navigation';
import { enter, runningMotionCount } from '@/lib/motion/animate';
import { __resetMotionWatchForTests } from '@/lib/motion/mode';
import { useListMotion } from '@/lib/motion/useListMotion';
import { useScreenTransition } from '@/lib/motion/useScreenTransition';
import { SlidingIndicator } from '@/components/motion/SlidingIndicator';

const animate = vi.fn();
const isTab = (p: string) => ['/explore', '/my-lists', '/activity', '/profile'].includes(p);

// Nothing to switch on any more: these run exactly as production does (no VITE_DEMO, no attributes).
const proposed = () => {};

beforeEach(() => {
  animate.mockReset().mockImplementation(function (this: Element) { const a = { effect: { target: this }, cancel: vi.fn(() => a.oncancel?.()), onfinish: null, oncancel: null as null | (() => void) }; return a; });
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
  vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList);
  h.haptic.mockReset();
  __resetNavigationForTests();
  __resetMotionWatchForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('navigation direction', () => {
  const at = (key: string, path: string, idx: number | null) => ({ key, path, idx });
  it.each([
    ['first render', null, at('b', '/my-lists', 0), 'PUSH', 'none'],
    ['deeper screen', at('a', '/my-lists', 1), at('b', '/my-lists/1', 2), 'PUSH', 'forward'],
    ['browser back', at('b', '/my-lists/1', 2), at('a', '/my-lists', 1), 'POP', 'back'],
    ['browser forward', at('a', '/my-lists', 1), at('b', '/my-lists/1', 2), 'POP', 'forward'],
    ['tab to tab', at('a', '/explore', 1), at('b', '/my-lists', 2), 'PUSH', 'tab'],
    ['tab bar from a deeper screen', at('a', '/my-lists/1', 3), at('b', '/explore', 4), 'PUSH', 'tab'],
    ['redirect', at('a', '/home', 1), at('b', '/explore', 1), 'REPLACE', 'none'],
    ['same screen, new query', at('a', '/my-lists', 1), at('b', '/my-lists', 2), 'PUSH', 'none'],
    ['external history change (no position)', at('a', '/my-lists', null), at('b', '/my-lists/1', null), 'POP', 'none'],
  ] as const)('%s', (_, prev, next, type, kind) => {
    expect(classifyNavigation(prev, next, type as Parameters<typeof classifyNavigation>[2], isTab)).toBe(kind);
  });
});

describe('production default (CP23B)', () => {
  it('runs in an ordinary build with no switch: no VITE_DEMO, no attribute on the page', () => {
    expect(import.meta.env.VITE_DEMO).not.toBe('1');
    expect(document.documentElement.dataset.motion).toBeUndefined();
    expect(enter(document.createElement('div'), { opacity: 0 }, { duration: 'nav' })).not.toBeNull();
    const { container } = render(<div data-motion-segments=""><button aria-selected="true">A</button><SlidingIndicator /></div>);
    expect(container.querySelector('[data-motion-indicator]')).toBeTruthy();
  });

  it('no Current/Proposed branching left in the app; the motion CSS is unscoped, with no transition: all', () => {
    for (const f of ['src/lib/motion/mode.ts', 'src/lib/motion/animate.ts', 'src/components/lists/v2/ItemSheet.tsx', 'src/pages/CustomListDetail.tsx', 'src/components/motion/SlidingIndicator.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/proposedMotion|useMotionMode|data-motion="proposed"/);
    }
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).not.toMatch(/data-motion="proposed"|data-reduce-motion/);
    const block = css.slice(css.lastIndexOf('/*', css.indexOf('CP23 motion system'))).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(block).toMatch(/\[data-motion-surface="sheet"\]\[data-state="open"\]/);
    expect(block).not.toMatch(/transition:\s*all/);
  });

  it('the preview panel, its simulated settings and slow playback exist only in the demo build', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/import\.meta\.env\.VITE_DEMO === "1" \? lazy\(\(\) => import\("@\/demo\/motionPreview\/MotionPreview"\)\) : null/);
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/motionPreview\\\/MotionPreview\$\/, replacement: .*MotionPreview\.stub\.tsx/);
    const mode = readFileSync('src/lib/motion/mode.ts', 'utf8');
    expect(mode).toMatch(/if \(import\.meta\.env\.VITE_DEMO !== '1'\) return 1;/); // slow playback
    expect(mode).toMatch(/VITE_DEMO === '1' && root\(\)\?\.dataset\.reduceMotion/); // simulated setting
    expect(readFileSync('src/demo/motionPreview/flag.ts', 'utf8')).toMatch(/import '\.\/preview\.css'/);
  });
});

describe('the motion layer', () => {
  it('animates transform/opacity only, and a repeat cancels the one still running', () => {
    proposed();
    const el = document.createElement('div');
    const first = { cancel: vi.fn(), onfinish: null, oncancel: null };
    animate.mockReturnValueOnce(first);
    enter(el, { transform: 'translate3d(28px,0,0)', opacity: 0.4 }, { duration: 'nav' });
    enter(el, { transform: 'translate3d(-28px,0,0)', opacity: 0.4 }, { duration: 'nav' });
    expect(first.cancel).toHaveBeenCalled();
    const [frames, timing] = animate.mock.calls[1];
    expect(Object.keys(frames[0]).sort()).toEqual(['opacity', 'transform']);
    expect(timing.duration).toBe(260);
  });

  it('Reduce Motion: no movement at all', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
    expect(enter(document.createElement('div'), { transform: 'scale(0.9)' }, { duration: 'filter' })).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it('a screen with fixed parts only fades (a transform would carry them along)', () => {
    proposed();
    const screen = document.createElement('div');
    screen.innerHTML = '<main><div class="fixed bottom-0">bar</div><p>content</p></main>';
    enterScreen(screen, 'forward');
    expect(animate.mock.calls[0][0][0]).toEqual({ opacity: 0.4 });
    const plain = document.createElement('div');
    plain.innerHTML = '<main><p>content</p></main>';
    enterScreen(plain, 'back');
    expect(animate.mock.calls[1][0][0].transform).toBe('translate3d(-28px,0,0)');
    enterScreen(document.createElement('div'), 'forward'); // empty: nothing
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it('lists: nothing on first render, loads or refreshes; only a newly added row rises in; a filter swap fades the list once', () => {
    proposed();
    function List({ ids, k }: { ids: string[]; k: string }) {
      const ref = useListMotion<HTMLDivElement>(ids, k);
      return <div ref={ref} data-testid="list">{ids.map((id) => <button key={id} data-motion-row={id}>{id}</button>)}</div>;
    }
    const v = render(<List ids={[]} k="list|a" />);
    v.rerender(<List ids={['1', '2', '3', '4']} k="list|a" />); // the first load
    v.rerender(<List ids={['1', '2', '3', '4']} k="list|a" />); // a refresh
    expect(animate).not.toHaveBeenCalled();
    v.rerender(<List ids={['1', '2', '3', '4', '5']} k="list|a" />); // added (or Undo restored)
    expect(animate).toHaveBeenCalledTimes(1);
    expect((animate.mock.contexts[0] as HTMLElement).getAttribute('data-motion-row')).toBe('5');
    v.rerender(<List ids={['9']} k="list|b" />); // another status
    expect(animate).toHaveBeenCalledTimes(2);
    expect((animate.mock.contexts[1] as HTMLElement).dataset.testid).toBe('list');
    v.rerender(<List ids={['9', 'a', 'b', 'c', 'd']} k="list|b" />); // a big refresh isn't an "add"
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it('the sliding indicator is placed without motion, then slides to a new choice', async () => {
    proposed();
    function Seg() {
      const [v, setV] = useState('a');
      return (
        <div data-motion-segments="">
          {['a', 'b'].map((x) => <button key={x} aria-selected={v === x} onClick={() => setV(x)}>{x}</button>)}
          <SlidingIndicator />
        </div>
      );
    }
    const { container, getByText } = render(<Seg />);
    const ind = container.querySelector<HTMLElement>('[data-motion-indicator]')!;
    expect(ind).toBeTruthy();
    expect(ind.getAttribute('aria-hidden')).toBe('true');
    expect(ind.style.transition).toBe('none');
    expect(container.firstElementChild!.hasAttribute('data-indicator-ready')).toBe(true);
    await act(async () => { getByText('b').click(); await new Promise((r) => setTimeout(r, 0)); });
    expect(ind.style.transition).toMatch(/transform 200ms/);
  });

  it("the indicator leaves its control as it found it (no lasting style on the parent)", () => {
    const v = render(<div data-motion-segments="" data-testid="host"><button aria-selected="true">A</button><SlidingIndicator /></div>);
    const host = v.getByTestId('host');
    expect(host.style.position).toBe('relative');
    v.rerender(<div data-motion-segments="" data-testid="host"><button aria-selected="true">A</button></div>);
    expect(host.style.position).toBe('');
    expect(host.hasAttribute('data-indicator-ready')).toBe(false);
  });
});

describe('screens', () => {
  function Screen() {
    const path = useLocation().pathname;
    const ref = useScreenTransition('route', path);
    return <div ref={ref}><main>{path}</main></div>;
  }
  function Go({ to }: { to: string | null }) {
    const navigate = useNavigate();
    useEffect(() => { if (to) navigate(to); }, [to, navigate]);
    return null;
  }
  const tree = (to: string | null, account: string) => (
    <MemoryRouter initialEntries={['/my-lists']}>
      <Go to={to} />
      <Screen key={account} />
    </MemoryRouter>
  );

  it('pushing a deeper screen moves it in; the first screen and a remount for another account do not', () => {
    proposed();
    const v = render(tree(null, 'me'));
    expect(animate).not.toHaveBeenCalled(); // first render
    v.rerender(tree('/my-lists/1', 'me'));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0][0].transform).toBe('translate3d(28px,0,0)');
    v.rerender(tree('/my-lists/1', 'someone-else')); // AccountBoundary-style remount: never animated in
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it('a route change settles whatever was still running (e.g. a chip settling on the screen being left)', () => {
    const v = render(tree(null, 'me'));
    const chip = enter(document.createElement('div'), { transform: 'scale(0.94)' }, { duration: 'filter' })!;
    v.rerender(tree('/my-lists/2', 'me'));
    expect(chip.cancel).toHaveBeenCalled();
    expect(runningMotionCount()).toBe(1); // only the incoming screen
  });
});

/** Split a selector list on its top-level commas (not those inside :is(...)). */
function topLevel(sel: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  return [...out, cur];
}
