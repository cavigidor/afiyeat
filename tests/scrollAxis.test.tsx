/**
 * Release 1.1 correction: every scrolling container moves only along its intended axis.
 *
 * The reported bug: Explore's horizontal filter row could be dragged (and rubber-banded) vertically on
 * iPhone, leaving a gap under the search field and the chips clipped at the header's edge. Causes:
 * overflow-x auto made overflow-y auto too, the chips' 2px tap halos overflowed the row vertically, and
 * scrollIntoView scrolled the row (and its ancestors) on both axes.
 *
 * These tests audit the source so a new row or scroller can't bring it back; the real touch behaviour is
 * checked in Chrome by scripts/layout/axis-check.mjs (npm run axis:check) and on a physical iPhone
 * (docs/release/consolidated/IPHONE_ACCEPTANCE.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealInRow } from '@/lib/scrollAxis';

vi.mock('@/lib/haptics', () => ({ hapticTap: vi.fn(), hapticSuccess: vi.fn() }));

const SRC = path.resolve(__dirname, '../src');
const CSS = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return sourceFiles(p);
    return /\.(tsx|ts)$/.test(d.name) ? [p] : [];
  });
}
const FILES = sourceFiles(SRC).map((f) => ({ file: path.relative(SRC, f), text: fs.readFileSync(f, 'utf8') }));

/** Every class string (in quotes or backticks) that contains the given token. */
function classStringsWith(token: RegExp) {
  const out: { file: string; cls: string }[] = [];
  for (const { file, text } of FILES) {
    for (const m of text.matchAll(/(["'`])((?:(?!\1)[^\n])*)\1/g)) {
      if (token.test(m[2])) out.push({ file, cls: m[2] });
    }
  }
  return out;
}

function ruleBody(selector: string) {
  const i = CSS.indexOf(`${selector} {`);
  expect(i, `${selector} is defined in index.css`).toBeGreaterThan(-1);
  return CSS.slice(i, CSS.indexOf('}', i));
}

describe('horizontal rows scroll sideways only', () => {
  it('.rail never becomes a vertical scroller and keeps a hard swipe inside it', () => {
    const rail = ruleBody('.rail');
    expect(rail).toMatch(/overflow-x:\s*auto/);
    expect(rail).toMatch(/overflow-y:\s*hidden/);
    expect(rail).toMatch(/overscroll-behavior-x:\s*contain/);
  });

  it('.scroll-x is the axis-locked utility for rows without snapping', () => {
    const row = ruleBody('.scroll-x');
    expect(row).toMatch(/overflow-x:\s*auto/);
    expect(row).toMatch(/overflow-y:\s*hidden/);
    expect(row).toMatch(/overscroll-behavior-x:\s*contain/);
    expect(row).toMatch(/scrollbar-width:\s*none/);
    // No touch-action on rows: a vertical swipe that starts on one must still scroll the page or sheet.
    expect(row).not.toMatch(/touch-action/);
    expect(ruleBody('.rail')).not.toMatch(/touch-action/);
  });

  it('no row uses bare overflow-x-auto (which also makes it scroll vertically)', () => {
    const bare = classStringsWith(/(^|\s)overflow-x-(auto|scroll)(\s|$)/);
    expect(bare.map((b) => `${b.file}: ${b.cls}`)).toEqual([]);
  });

  it('every sideways row in the app is a .rail or .scroll-x', () => {
    const rows = classStringsWith(/(^|\s)(rail|scroll-x)(\s|$)/);
    const files = new Set(rows.map((r) => r.file));
    for (const f of [
      'components/explore/FilterChips.tsx',
      'components/picks/OfficialCollections.tsx',
      'components/discovery/DiscoverySection.tsx',
      'pages/AfiyeatPicks.tsx',
      'components/editor/CompactEditor.tsx',
      'components/lists/v2/ListControls.tsx',
      'components/lists/v2/ItemSheet.tsx',
      'components/lists/v2/QuickAdd.tsx',
      'components/lists/AddItemDialog.tsx',
      'components/globe/MyWorld.tsx',
    ]) expect(files, f).toContain(f);
  });

  it('chip rows whose tap halos reach outside the chips make room for them without moving anything', () => {
    // Chips with after:-inset-y-0.5 halos sit in a row with 2px of room above (and below), taken back by a
    // matching negative margin - so the row has nothing to scroll vertically and the layout is unchanged.
    const haloRows: [string, RegExp][] = [
      ['components/explore/FilterChips.tsx', /rail[^"]*-my-0\.5[^"]*py-0\.5/],
      ['components/picks/OfficialCollections.tsx', /rail[^"]*-my-0\.5[^"]*py-0\.5/],
      ['pages/AfiyeatPicks.tsx', /rail[^"]*-my-0\.5[^"]*py-0\.5/],
      ['components/lists/v2/ListControls.tsx', /-mt-0\.5[^"]*scroll-x[^"]*pb-1 pt-0\.5/],
    ];
    for (const [file, re] of haloRows) {
      const text = FILES.find((f) => f.file === file)!.text;
      expect(text, file).toMatch(re);
    }
  });
});

describe('vertical scrollers keep their scroll to themselves', () => {
  it('every overflow-y-auto / overflow-auto container has overscroll-contain', () => {
    const scrollers = classStringsWith(/(^|\s)overflow-(y-)?auto(\s|$)/);
    expect(scrollers.length).toBeGreaterThan(20);
    const leaking = scrollers.filter((s) => !/(^|\s)overscroll-(contain|none)(\s|$)/.test(s.cls));
    expect(leaking.map((l) => `${l.file}: ${l.cls}`)).toEqual([]);
  });

  it('the Radix scroll area (recipe dialogs) is contained too', () => {
    const text = FILES.find((f) => f.file === 'components/ui/scroll-area.tsx')!.text;
    expect(text).toMatch(/Viewport className="[^"]*overscroll-contain/);
  });

  it('#root clips sideways overflow without becoming a nested vertical scroller', () => {
    const root = ruleBody('#root');
    expect(root).toMatch(/overflow-x:\s*clip/);
    expect(root).toMatch(/overscroll-behavior-y:\s*none/);
  });

  it('the page itself never rubber-bands (and maps keep their own gestures)', () => {
    expect(CSS).toMatch(/overscroll-behavior-y:\s*none/);
    expect(CSS).toMatch(/touch-action:\s*manipulation/);
  });
});

describe('revealInRow', () => {
  function row({ scrollWidth = 1400, clientWidth = 390, scrollLeft = 0 } = {}) {
    const el = document.createElement('div');
    Object.defineProperty(el, 'scrollWidth', { value: scrollWidth });
    Object.defineProperty(el, 'clientWidth', { value: clientWidth });
    el.scrollLeft = scrollLeft;
    el.getBoundingClientRect = () => ({ left: 0, right: clientWidth, top: 100, bottom: 144, width: clientWidth, height: 44, x: 0, y: 100, toJSON: () => ({}) });
    el.scrollTo = vi.fn() as unknown as typeof el.scrollTo;
    document.body.appendChild(el);
    return el;
  }
  function chip(parent: HTMLElement, left: number, width = 120) {
    const c = document.createElement('button');
    c.getBoundingClientRect = () => ({ left, right: left + width, top: 102, bottom: 142, width, height: 40, x: left, y: 102, toJSON: () => ({}) });
    parent.appendChild(c);
    return c;
  }
  afterEach(() => { document.body.innerHTML = ''; });

  it('scrolls the row sideways only - never on y, never the page', () => {
    const r = row();
    const c = chip(r, 800);
    const spy = vi.fn();
    c.scrollIntoView = spy;
    revealInRow(r, c);
    expect(spy).not.toHaveBeenCalled();
    expect(r.scrollTo).toHaveBeenCalledTimes(1);
    const arg = (r.scrollTo as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(Object.keys(arg).sort()).toEqual(['behavior', 'left']);
    expect(arg.left).toBe(Math.round(800 - (390 - 120) / 2));
  });

  it('clamps to the ends of the row', () => {
    const r = row();
    const c = chip(r, 1290, 110);
    revealInRow(r, c);
    expect((r.scrollTo as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].left).toBe(1400 - 390);
  });

  it('does nothing when the row has nothing to scroll, or the chip is already centred', () => {
    const short = row({ scrollWidth: 390 });
    revealInRow(short, chip(short, 200));
    expect(short.scrollTo).not.toHaveBeenCalled();
    const r = row();
    revealInRow(r, chip(r, 135, 120));
    expect(r.scrollTo).not.toHaveBeenCalled();
  });

  it('ignores a chip that is not in the row', () => {
    const r = row();
    revealInRow(r, document.createElement('button'));
    revealInRow(null, null);
    expect(r.scrollTo).not.toHaveBeenCalled();
  });
});

describe('Explore filter chips', () => {
  let intoView: ReturnType<typeof vi.fn>;
  let scrollTo: ReturnType<typeof vi.fn>;
  let rect: { mockRestore: () => void };
  beforeEach(() => {
    intoView = vi.fn();
    scrollTo = vi.fn();
    // tests/setup.ts stubs scrollIntoView on HTMLElement.prototype, so spy on that one.
    HTMLElement.prototype.scrollIntoView = intoView as unknown as HTMLElement['scrollIntoView'];
    HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement['scrollTo'];
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return this.getAttribute('role') === 'tablist' ? 1400 : 0; } });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.getAttribute('role') === 'tablist' ? 390 : 0; } });
    // Lay the chips out 130px apart in a 390px row, so the last one is far off to the right.
    rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const i = this.getAttribute('role') === 'tab' ? Array.from(this.parentElement!.children).indexOf(this) : -1;
      const [left, width] = i >= 0 ? [i * 130, 120] : [0, 390];
      return { left, right: left + width, width, top: 100, bottom: 140, height: 40, x: left, y: 100, toJSON: () => ({}) } as DOMRect;
    });
  });
  afterEach(() => {
    rect.mockRestore();
    HTMLElement.prototype.scrollIntoView = () => {};
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTo;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
  });

  it('bring the selected chip into view by scrolling the row sideways, never with scrollIntoView', async () => {
    const { FilterChips } = await import('@/components/explore/FilterChips');
    const { EXPLORE_FILTERS } = await import('@/lib/exploreFilters');
    const last = EXPLORE_FILTERS[EXPLORE_FILTERS.length - 1];
    const { rerender } = render(<FilterChips value={EXPLORE_FILTERS[0].id} onChange={() => {}} />);
    rerender(<FilterChips value={last.id} onChange={() => {}} />);
    expect(intoView).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalled();
    for (const [arg] of scrollTo.mock.calls) expect(arg).not.toHaveProperty('top');
  });

  it('render one axis-locked row with room for the tap halos and no layout shift', async () => {
    const { FilterChips } = await import('@/components/explore/FilterChips');
    render(<FilterChips value="all" onChange={() => {}} />);
    const row = screen.getByRole('tablist', { name: 'What to explore' });
    expect(row.className).toMatch(/(^|\s)rail(\s|$)/);
    expect(row.className).toMatch(/(^|\s)py-0\.5(\s|$)/);
    expect(row.className).toMatch(/(^|\s)-my-0\.5(\s|$)/);
    // A plain wrapper, so the header's space-y margin combines with the row's negative margin.
    expect(row.parentElement!.tagName).toBe('DIV');
    expect(row.parentElement!.className).toBe('');
  });
});
