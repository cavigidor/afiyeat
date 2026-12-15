// CP23: the selection of a segmented control drawn as one indicator that slides between options (Lists'
// Mine / Shared / Discover, status segments, Grid / Rows, My World's categories...). Place it inside the
// control, whose container carries `data-motion-segments`.
//
// The options keep their text, size and layout; only the background moves. The first placement never
// animates (no movement on first render), Reduce Motion makes it jump - and turning Reduce Motion on
// mid-slide settles it at once - and a resize re-places it. The only change to the control itself is a
// `position: relative` when it had none (needed to place the indicator), undone when the indicator goes.
import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { ms, useReducedMotion } from '@/lib/motion/mode';
import { EASE } from '@/lib/motion/tokens';

const SELECTED = ':scope > :is([aria-selected="true"], [aria-pressed="true"], [aria-checked="true"], [data-state="active"])';

export function SlidingIndicator({ className }: { className?: string }) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const position = getComputedStyle(host).position;
    const madeRelative = !position || position === 'static';
    if (madeRelative) host.style.position = 'relative';
    let placed = false;
    const place = () => {
      const active = host.querySelector<HTMLElement>(SELECTED);
      if (!active) { el.style.opacity = '0'; return; }
      const animate = placed && !reduced;
      el.style.transition = animate
        ? `transform ${ms('filter')}ms ${EASE.standard}, width ${ms('filter')}ms ${EASE.standard}, height ${ms('filter')}ms ${EASE.standard}`
        : 'none';
      el.style.width = `${active.offsetWidth}px`;
      el.style.height = `${active.offsetHeight}px`;
      el.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      el.style.opacity = '1';
      if (!placed) host.setAttribute('data-indicator-ready', '');
      placed = true;
    };
    place();
    const mo = new MutationObserver(place);
    mo.observe(host, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed', 'aria-checked', 'data-state'] });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { const was = placed; placed = false; place(); placed = was || placed; }) : null;
    ro?.observe(host);
    return () => {
      mo.disconnect();
      ro?.disconnect();
      host.removeAttribute('data-indicator-ready');
      if (madeRelative) host.style.position = '';
    };
  }, [reduced]);

  return <span ref={ref} aria-hidden data-motion-indicator className={cn('rounded-md bg-card shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]', className)} style={{ opacity: 0 }} />;
}
