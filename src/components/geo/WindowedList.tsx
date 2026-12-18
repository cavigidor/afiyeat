// CP26.1: a small windowed list for long, fixed-height rows (the geographic picker's 200+ countries or a
// country's hundreds of provinces). Only the rows near the visible part of the scroll area are mounted;
// the rest is empty space of the right height, so scrolling and the scroll bar behave as if all were there.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface WindowedListProps<T> {
  items: T[];
  /** Height in px of each item; rows of the same kind share a height. */
  heightOf: (item: T) => number;
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  /** Extra rows to keep mounted above and below the visible part. */
  overscan?: number;
  /** Rendered when the height of the scroll area is not known yet (tests, first paint). */
  initialRows?: number;
  className?: string;
  /** Content above the rows, inside the scroll area (scrolls with them). */
  header?: ReactNode;
  footer?: ReactNode;
  /** Changing this scrolls back to the top (a new level or a new search). */
  resetKey?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}

export function WindowedList<T>({
  items, heightOf, keyOf, render, overscan = 6, initialRows = 24, className, header, footer, resetKey, ...aria
}: WindowedListProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0, headH: 0 });
  const offsets = useMemo(() => {
    const o = new Array<number>(items.length + 1);
    o[0] = 0;
    for (let i = 0; i < items.length; i++) o[i + 1] = o[i] + heightOf(items[i]);
    return o;
  }, [items, heightOf]);
  const total = offsets[items.length];

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setView((v) => {
      const next = { top: el.scrollTop, height: el.clientHeight, headH: head.current?.offsetHeight ?? 0 };
      return next.top === v.top && next.height === v.height && next.headH === v.headH ? v : next;
    });
  }, []);

  useLayoutEffect(measure, [measure, items]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => { cancelAnimationFrame(frame); el.removeEventListener('scroll', onScroll); ro?.disconnect(); };
  }, [measure]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; measure(); }, [resetKey, measure]);

  // First row whose bottom is below the top of the view (binary search over the offsets).
  const firstVisible = (y: number) => {
    let lo = 0, hi = items.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= y) lo = mid + 1; else hi = mid; }
    return lo;
  };
  let start = 0, end = Math.min(items.length, initialRows);
  if (view.height > 0) {
    const y = Math.max(0, view.top - view.headH);
    start = Math.max(0, firstVisible(y) - overscan);
    end = Math.min(items.length, firstVisible(y + view.height) + 1 + overscan);
  }

  return (
    <div ref={scroller} className={cn('relative overflow-y-auto overscroll-contain', className)} {...aria}>
      {header && <div ref={head}>{header}</div>}
      <ul role="listbox" aria-label={aria['aria-label']} style={{ height: total, position: 'relative' }} className="m-0 list-none p-0">
        {items.slice(start, end).map((item, i) => (
          <li
            key={keyOf(item)}
            style={{ position: 'absolute', top: offsets[start + i], left: 0, right: 0, height: heightOf(item) }}
            className="list-none"
          >
            {render(item)}
          </li>
        ))}
      </ul>
      {footer}
    </div>
  );
}
