// CP23: selection movement for pill rows (Explore presets, Picks categories, status pills, choice chips).
// When a pill becomes the selected one, it settles in with a short, restrained spring; colours change
// smoothly in CSS. Nothing moves on first render or when a list of pills simply re-renders.
import { useCallback, useEffect, useRef } from 'react';
import { enter } from './animate';
import { proposedMotion } from './mode';

const SELECTED = '[aria-selected="true"], [aria-pressed="true"], [aria-checked="true"], [data-state="active"]';

/** A callback ref for a row of pills: the newly selected one settles in. */
export function useSelectionMotion<T extends HTMLElement>(forward?: React.Ref<T>) {
  const observer = useRef<MutationObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return useCallback((el: T | null) => {
    if (typeof forward === 'function') forward(el);
    else if (forward && typeof forward === 'object') (forward as React.MutableRefObject<T | null>).current = el;
    observer.current?.disconnect();
    observer.current = null;
    if (!el || !proposedMotion() || typeof MutationObserver === 'undefined') return;
    observer.current = new MutationObserver((records) => {
      for (const r of records) {
        const t = r.target as HTMLElement;
        if (t.parentElement === el && t.matches(SELECTED) && r.oldValue !== t.getAttribute(r.attributeName!)) {
          enter(t, { transform: 'scale(0.94)' }, { duration: 'filter', easing: 'spring' });
        }
      }
    });
    observer.current.observe(el, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['aria-selected', 'aria-pressed', 'aria-checked', 'data-state'] });
  }, [forward]);
}
