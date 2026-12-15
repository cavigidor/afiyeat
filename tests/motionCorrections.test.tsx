/**
 * CP23B - the three PM corrections, as behaviour:
 * 1. Privacy-safe sheet dismissal: only an intentional dismissal keeps the item on screen while the sheet
 *    animates away; access loss, a failed permission check, deletion, an account change or sign-out
 *    remove it at once (while opening, while shown and while dismissing), and the snapshot (details,
 *    photo references) is released when the exit ends or is interrupted. Closing surfaces are inert.
 * 2. Completion feedback follows the existing completion semantics and a confirmed local action only.
 * 3. Reduce Motion is live: turning it on cancels running animations and settles indicators at once.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  uid: 'owner' as string | null,
  haptic: vi.fn(),
  signed: [] as string[][],
  reduce: false,
  mqListeners: new Set<() => void>(),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.uid ? { id: h.uid } : null, loading: false }) }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: h.haptic, hapticTap: vi.fn(), hapticWarning: vi.fn() }));
vi.mock('@/hooks/useSignedImageUrl', () => ({
  useSignedImageUrls: (paths: string[]) => { h.signed.push(paths); return { signedUrls: paths.map((p) => `signed:${p}`) }; },
  useSignedImageUrl: () => ({ signedUrl: null }),
}));
// The sheet primitive, reduced to what matters here: whether it's open, what it shows, a way to dismiss
// it the way a person does, and the exit animation's end.
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ open, onOpenChange, children }: { open: boolean; onOpenChange: (o: boolean) => void; children: React.ReactNode }) => (
    <div data-testid="sheet" data-open={String(open)}>
      <button type="button" onClick={() => onOpenChange(false)}>swipe away</button>
      {children}
    </div>
  ),
  SheetContent: ({ children, onAnimationEnd }: { children: React.ReactNode; onAnimationEnd?: React.AnimationEventHandler }) => (
    <div data-testid="content" onAnimationEnd={onAnimationEnd}>{children}</div>
  ),
  SheetTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  SheetDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { ItemSheet } from '@/components/lists/v2/ItemSheet';
import { installClosingSurfaceGuard } from '@/lib/motion/closingSurfaces';
import { enter, runningMotionCount, settleAll } from '@/lib/motion/animate';
import { __resetMotionWatchForTests } from '@/lib/motion/mode';
import { SlidingIndicator } from '@/components/motion/SlidingIndicator';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import type { CustomList } from '@/components/lists/CreateListDialog';

const list = { id: 'l1', name: 'Coffee', show_photos: true, show_rating: false, show_price: false } as unknown as CustomList;
const make = (id: string, status: string, extra: Partial<CustomListItem> = {}) =>
  ({ id, name: `Item ${id}`, status_id: status, images: [], ...extra }) as unknown as CustomListItem;
const personal = [{ id: 'want', name: 'Want to try' }, { id: 'tried', name: 'Tried' }, { id: 'loved', name: 'Loved it' }];

function mockMatchMedia() {
  vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({
    get matches() { return /reduce/.test(q) ? h.reduce : false; },
    media: q, onchange: null,
    addEventListener: (_: string, f: () => void) => h.mqListeners.add(f),
    removeEventListener: (_: string, f: () => void) => h.mqListeners.delete(f),
    addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }) as unknown as MediaQueryList);
}
const setSystemReduce = (v: boolean) => { h.reduce = v; act(() => h.mqListeners.forEach((f) => f())); };

beforeEach(() => {
  h.uid = 'owner'; h.reduce = false; h.signed = []; h.haptic.mockReset(); h.mqListeners.clear();
  __resetMotionWatchForTests();
  mockMatchMedia();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

type HostProps = { items: CustomListItem[]; statuses?: typeof personal; onMove?: (i: CustomListItem, s: string) => Promise<boolean>; values?: Record<string, unknown> };
/** The list screen's part: which item is open, and whether it's still readable. */
function Host({ items, statuses = personal, onMove = async () => true, values }: HostProps) {
  const [openId, setOpenId] = useState<string | null>('a');
  const current = items.find((i) => i.id === openId) ?? null;
  return (
    <>
      <button type="button" onClick={() => setOpenId('a')}>open a</button>
      <button type="button" onClick={() => setOpenId('b')}>open b</button>
      <ItemSheet item={current} list={list} types={[]} statuses={statuses as never} onClose={() => setOpenId(null)}
        onEdit={() => setOpenId(null)} onDelete={() => {}} onMove={onMove} isAvailable={(id) => items.some((i) => i.id === id)}
        fields={[{ key: 'notes', label: 'Private note', type: 'text' } as never]} values={current ? (values as never) : undefined} />
    </>
  );
}
const shown = () => screen.queryByText('Item a') !== null;
const isOpen = () => screen.queryByTestId('sheet')?.getAttribute('data-open') === 'true';

describe('1. privacy-safe sheet dismissal', () => {
  const a = make('a', 'want', { images: [{ id: 'p1', image_url: 'owner/a.jpg' }] as never });

  it('an intentional dismissal keeps the item only while it animates away, then releases it (and its photo links)', () => {
    render(<Host items={[a]} values={{ notes: 'gate code 1234' }} />);
    expect(screen.getByText('gate code 1234')).toBeTruthy();
    fireEvent.click(screen.getByText('swipe away'));
    expect(isOpen()).toBe(false);
    expect(shown()).toBe(true); // sliding away, showing what it showed
    expect(screen.getByText('gate code 1234')).toBeTruthy();
    fireEvent.animationEnd(screen.getByTestId('content'));
    expect(screen.queryByTestId('sheet')).toBeNull(); // released: nothing kept
    expect(h.signed.at(-1)).toEqual([]); // no signed photo references kept after dismissal
  });

  it('an interrupted exit is released by its fallback timer', () => {
    vi.useFakeTimers();
    render(<Host items={[a]} />);
    fireEvent.click(screen.getByText('swipe away'));
    expect(shown()).toBe(true);
    act(() => { vi.advanceTimersByTime(460); });
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('access revoked while dismissing: the content goes at once', () => {
    const v = render(<Host items={[a]} />);
    fireEvent.click(screen.getByText('swipe away'));
    expect(shown()).toBe(true);
    v.rerender(<Host items={[]} />); // the shared list can't be re-read (CP20.1 empties it)
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('signed out or another account while dismissing: the content goes at once', () => {
    const v = render(<Host items={[a]} />);
    fireEvent.click(screen.getByText('swipe away'));
    h.uid = 'someone-else';
    v.rerender(<Host items={[a]} />);
    expect(screen.queryByTestId('sheet')).toBeNull();
    h.uid = null;
    v.rerender(<Host items={[a]} />);
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('access lost or a permission re-check failing while the sheet is shown: gone at once, nothing kept for an exit', () => {
    const v = render(<Host items={[a]} />);
    expect(shown()).toBe(true);
    v.rerender(<Host items={[]} />);
    expect(screen.queryByTestId('sheet')).toBeNull();
    v.rerender(<Host items={[a]} />); // readable again: it was never "dismissed", so nothing reappears from memory
    expect(shown()).toBe(true); // (the person's open item is simply shown again from fresh data)
  });

  it('access failing while the sheet is opening: never shown', () => {
    render(<Host items={[]} />);
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('deleted (here or by the other member) while shown: gone at once', () => {
    const v = render(<Host items={[a, make('b', 'want')]} />);
    v.rerender(<Host items={[make('b', 'want')]} />);
    expect(screen.queryByText('Item a')).toBeNull();
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('Reduce Motion: a dismissal keeps nothing at all', () => {
    h.reduce = true;
    render(<Host items={[a]} />);
    fireEvent.click(screen.getByText('swipe away'));
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('reopening during the exit shows the new item, not the old snapshot', () => {
    render(<Host items={[a, make('b', 'want')]} />);
    fireEvent.click(screen.getByText('swipe away'));
    fireEvent.click(screen.getByText('open b'));
    expect(screen.queryByText('Item a')).toBeNull();
    expect(screen.getByText('Item b')).toBeTruthy();
    expect(isOpen()).toBe(true);
  });

  it('a sheet, dialog or menu on its way out is inert; reopened, it is reachable again', async () => {
    const stop = installClosingSurfaceGuard(document.body);
    const el = document.createElement('div');
    el.setAttribute('data-motion-surface', 'sheet');
    el.setAttribute('data-state', 'open');
    document.body.appendChild(el);
    el.setAttribute('data-state', 'closed');
    await Promise.resolve();
    expect(el.hasAttribute('inert')).toBe(true);
    el.setAttribute('data-state', 'open');
    await Promise.resolve();
    expect(el.hasAttribute('inert')).toBe(false);
    stop(); el.remove();
  });
});

describe('2. completion feedback', () => {
  const deferred = () => { let resolve!: (v: boolean) => void; const p = new Promise<boolean>((r) => { resolve = r; }); return { p, resolve }; };
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}$`) }));
  const acknowledged = () => document.querySelector('[data-motion-confirmed]')?.textContent ?? null;

  it('fires once, only after the save is confirmed, for what the status means on a personal list (by name)', async () => {
    const d = deferred();
    render(<Host items={[make('a', 'want')]} onMove={() => d.p} />);
    tap('Tried');
    fireEvent.click(screen.getByText('Tried').closest('button')!); // rapid repeat while pending: ignored
    expect(h.haptic).not.toHaveBeenCalled();
    expect(acknowledged()).toBeNull();
    await act(async () => { d.resolve(true); });
    expect(h.haptic).toHaveBeenCalledTimes(1);
    expect(acknowledged()).toBe('Tried');
  });

  it('does not confirm an old save after closing and reopening the same item', async () => {
    const d = deferred();
    render(<Host items={[make('a', 'want')]} onMove={() => d.p} />);
    tap('Tried');
    fireEvent.click(screen.getByText('swipe away'));
    tap('open a');
    await act(async () => { d.resolve(true); });
    expect(h.haptic).not.toHaveBeenCalled();
    expect(acknowledged()).toBeNull();
  });

  it('recovers after rejection and cancels the check on Undo', async () => {
    const move = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue(true);
    const v = render(<Host items={[make('a', 'want')]} onMove={move} />);
    await act(async () => tap('Tried'));
    expect(h.haptic).not.toHaveBeenCalled();
    await act(async () => tap('Tried'));
    v.rerender(<Host items={[make('a', 'tried')]} onMove={move} />);
    expect(acknowledged()).toBe('Tried');
    v.rerender(<Host items={[make('a', 'want')]} onMove={move} />);
    expect(acknowledged()).toBeNull();
  });

  it('a failed save: no acknowledgement, no haptic', async () => {
    render(<Host items={[make('a', 'want')]} onMove={async () => false} />);
    await act(async () => { tap('Tried'); });
    expect(h.haptic).not.toHaveBeenCalled();
    expect(acknowledged()).toBeNull();
  });

  it("a personal status the person named themselves isn't assumed done (CP15 rule)", async () => {
    render(<Host items={[make('a', 'want')]} />);
    await act(async () => { tap('Loved it'); });
    expect(h.haptic).not.toHaveBeenCalled();
  });

  it('shared lists: the status meaning decides - renamed, reordered, customised', async () => {
    const shared = [
      { id: 's-done', name: 'Loved it', meaning: 'done' }, // done is first, and renamed
      { id: 's-wish', name: 'Someday', meaning: 'wish' },
      { id: 's-other', name: 'Tried', meaning: 'other' }, // a done-sounding name that doesn't mean done
    ];
    render(<Host items={[make('a', 's-wish')]} statuses={shared as never} />);
    await act(async () => { tap('Tried'); });
    expect(h.haptic).not.toHaveBeenCalled();
    await act(async () => { tap('Loved it'); });
    expect(h.haptic).toHaveBeenCalledTimes(1);
  });

  it('a background refresh or the other member completing the item: nothing', () => {
    const v = render(<Host items={[make('a', 'want')]} />);
    v.rerender(<Host items={[make('a', 'tried')]} />);
    expect(h.haptic).not.toHaveBeenCalled();
    expect(acknowledged()).toBeNull();
  });

  it('done to another done status is not a new completion', async () => {
    const shared = [{ id: 'x', name: 'Been', meaning: 'done' }, { id: 'y', name: 'Loved', meaning: 'done' }];
    render(<Host items={[make('a', 'x')]} statuses={shared as never} />);
    await act(async () => { tap('Loved'); });
    expect(h.haptic).not.toHaveBeenCalled();
  });

  it('interrupted: the person moved to another item (or dismissed) before the save confirmed', async () => {
    const d = deferred();
    render(<Host items={[make('a', 'want'), make('b', 'want')]} onMove={() => d.p} />);
    tap('Tried');
    fireEvent.click(screen.getByText('open b'));
    await act(async () => { d.resolve(true); });
    expect(h.haptic).not.toHaveBeenCalled();
    expect(acknowledged()).toBeNull();
  });

  it('the acknowledgement timer is cancelled when the item changes, and resets after it', async () => {
    vi.useFakeTimers();
    render(<Host items={[make('a', 'want'), make('b', 'want')]} />);
    await act(async () => { tap('Tried'); });
    expect(acknowledged()).toBe('Tried');
    fireEvent.click(screen.getByText('open b'));
    expect(acknowledged()).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.click(screen.getByText('open a'));
    expect(acknowledged()).toBeNull(); // nothing replays on coming back
    expect(h.haptic).toHaveBeenCalledTimes(1);
  });

  it('unmounted while saving (screen left, account changed): no feedback, no stray state update', async () => {
    const d = deferred();
    const err = vi.spyOn(console, 'error');
    const v = render(<Host items={[make('a', 'want')]} onMove={() => d.p} />);
    tap('Tried');
    v.unmount();
    await act(async () => { d.resolve(true); });
    expect(h.haptic).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });
});

describe('3. live Reduce Motion', () => {
  const fakeAnimate = function (this: Element) {
    const a = { effect: { target: this }, cancel: vi.fn(() => a.oncancel?.()), oncancel: null as null | (() => void), onfinish: null };
    return a;
  };
  beforeEach(() => { (HTMLElement.prototype as unknown as { animate: unknown }).animate = vi.fn(fakeAnimate); });

  it('turning it on in the system cancels running animations; new ones then do nothing', () => {
    const el = document.createElement('div');
    const a = enter(el, { transform: 'translate3d(28px,0,0)' }, { duration: 'nav' })!;
    expect(runningMotionCount()).toBe(1);
    setSystemReduce(true);
    expect(a.cancel).toHaveBeenCalled(); // cancelled = settled at the final state
    expect(runningMotionCount()).toBe(0);
    expect(enter(el, { transform: 'scale(0.9)' }, { duration: 'filter' })).toBeNull();
    setSystemReduce(false);
    expect(enter(el, { transform: 'scale(0.9)' }, { duration: 'filter' })).not.toBeNull();
    settleAll();
  });

  it('the app going to the background settles everything', () => {
    enter(document.createElement('div'), { opacity: 0 }, { duration: 'nav' });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(runningMotionCount()).toBe(0);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('a sliding indicator mid-slide settles at once (no transition) and stays on the selected option', async () => {
    function Seg() {
      const [v, setV] = useState('a');
      return (
        <div data-motion-segments="">
          {['a', 'b'].map((x) => <button key={x} aria-pressed={v === x} onClick={() => setV(x)}>{x}</button>)}
          <SlidingIndicator />
        </div>
      );
    }
    const { container } = render(<Seg />);
    const ind = container.querySelector<HTMLElement>('[data-motion-indicator]')!;
    await act(async () => { screen.getByText('b').click(); await Promise.resolve(); });
    expect(ind.style.transition).toMatch(/transform 200ms/);
    setSystemReduce(true);
    expect(ind.style.transition).toBe('none');
    expect(ind.style.opacity).toBe('1');
    expect((container.firstElementChild as HTMLElement).hasAttribute('data-indicator-ready')).toBe(true);
    expect(screen.getByText('b').getAttribute('aria-pressed')).toBe('true'); // controls untouched and usable
  });
});
