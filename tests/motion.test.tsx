/**
 * CP23A motion system:
 * - navigation direction (push / back / tab / none) and one shared answer per location;
 * - production is unchanged: outside the demo build nothing animates, whatever the page says;
 * - with the proposed system: Web Animations only, cancelled on rapid repeats, nothing under Reduce Motion;
 * - lists: no motion on first render, refreshes or loads; only rows that newly appear; a filter swap is
 *   one brief fade of the (not remounted) list;
 * - completion feedback only once the saved status says so;
 * - the sliding indicator: placed without motion first, then slides; nothing without the proposed system;
 * - a new account's screen (remount) never animates in.
 * The real-browser behaviour (timings, touches, sheets, editors, globe) is checked by
 * scripts/motion/acceptance.mjs.
 */
import { readFileSync } from 'node:fs';
import { act, render, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ haptic: vi.fn() }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: h.haptic, hapticTap: vi.fn() }));

import { classifyNavigation, __resetNavigationForTests, enterScreen } from '@/lib/motion/navigation';
import { enter } from '@/lib/motion/animate';
import { proposedMotion } from '@/lib/motion/mode';
import { useListMotion } from '@/lib/motion/useListMotion';
import { useConfirmedCompletion } from '@/lib/motion/feedback';
import { useScreenTransition } from '@/lib/motion/useScreenTransition';
import { SlidingIndicator } from '@/components/motion/SlidingIndicator';

const animate = vi.fn();
const isTab = (p: string) => ['/explore', '/my-lists', '/activity', '/profile'].includes(p);

function proposed(on = true, reduce = false) {
  vi.stubEnv('VITE_DEMO', '1');
  document.documentElement.dataset.motion = on ? 'proposed' : 'current';
  if (reduce) document.documentElement.dataset.reduceMotion = '1'; else delete document.documentElement.dataset.reduceMotion;
}

beforeEach(() => {
  animate.mockReset().mockImplementation(() => ({ cancel: vi.fn(), onfinish: null, oncancel: null }));
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
  vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList);
  h.haptic.mockReset();
  __resetNavigationForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.reduceMotion;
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
    expect(classifyNavigation(prev, next, type, isTab)).toBe(kind);
  });
});

describe('production is unchanged (CP23A)', () => {
  it('outside the demo build nothing is proposed and nothing animates, even with the attribute set', () => {
    document.documentElement.dataset.motion = 'proposed';
    expect(proposedMotion()).toBe(false);
    expect(enter(document.createElement('div'), { opacity: 0 }, { duration: 'nav' })).toBeNull();
    const { container } = render(<div data-motion-segments=""><button aria-selected="true">A</button><SlidingIndicator /></div>);
    expect(container.querySelector('[data-motion-indicator]')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it('the proposed CSS is scoped to the proposed attribute; no transition: all', () => {
    const css = readFileSync('src/index.css', 'utf8');
    let block = css.slice(css.lastIndexOf('/*', css.indexOf('CP23 motion system'))).replace(/\/\*[\s\S]*?\*\//g, '');
    // Drop keyframes (animations only run when a scoped rule names them) and unwrap @media.
    block = block.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    block = block.replace(/@media[^{]+\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g, '$1');
    const selectors = [...block.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(20);
    for (const sel of selectors) {
      if (sel === ':root' || sel.startsWith('[data-motion-indicator]')) continue; // tokens; the indicator only exists in proposed mode
      for (const part of topLevel(sel)) expect(part.trim(), part).toMatch(/^html\[data-(motion="proposed"|reduce-motion="1")\]/);
    }
    expect(block).not.toMatch(/transition:\s*all/);
  });

  it('the preview panel and its settings exist only in the demo build', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/import\.meta\.env\.VITE_DEMO === "1" \? lazy\(\(\) => import\("@\/demo\/motionPreview\/MotionPreview"\)\) : null/);
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/motionPreview\\\/MotionPreview\$\/, replacement: .*MotionPreview\.stub\.tsx/);
  });
});

describe('with the proposed system', () => {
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
    proposed(true, true);
    expect(enter(document.createElement('div'), { transform: 'scale(0.9)' }, { duration: 'filter' })).toBeNull();
    vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: /reduce/.test(q), media: q }) as MediaQueryList);
    delete document.documentElement.dataset.reduceMotion;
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

  it('completion is acknowledged only when the saved status becomes the done one', () => {
    proposed();
    const { result, rerender } = renderHook(({ id, status }) => useConfirmedCompletion(id, status, 'done'), { initialProps: { id: 'i1', status: 'want' } });
    expect(result.current).toBe(false); // the tap: still pending, nothing shown
    rerender({ id: 'i1', status: 'done' }); // saved
    expect(result.current).toBe(true);
    expect(h.haptic).toHaveBeenCalledTimes(1);
    rerender({ id: 'i2', status: 'done' }); // another item that is simply done
    rerender({ id: 'i2', status: 'want' }); // undo
    expect(h.haptic).toHaveBeenCalledTimes(1);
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
