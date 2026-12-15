// CP23: localized motion for lists that change while you look at them. Rows that newly appear (an item
// added, an Undo restoring it, an item moved into this status) rise in; nothing animates on first render,
// when data merely refreshes with the same rows, or when a filter swaps in a different set (the list then
// changes at once, with only a brief fade of the whole list - it is not remounted).
import { useLayoutEffect, useRef } from 'react';
import { enter } from './animate';
import { proposedMotion } from './mode';

/**
 * `ids`: the rows shown, in order. `setKey`: changes when a filter/layout swaps in a different set.
 * Rows carry `data-motion-row="<id>"` inside the container the returned ref points at.
 */
export function useListMotion<T extends HTMLElement>(ids: string[], setKey: string) {
  const ref = useRef<T | null>(null);
  const known = useRef<{ setKey: string; ids: Set<string> } | null>(null);
  const joined = ids.join('|');

  useLayoutEffect(() => {
    const prev = known.current;
    known.current = { setKey, ids: new Set(ids) };
    // Nothing was shown before (first load, or a list that was empty): that's arriving, not a change.
    if (!proposedMotion() || !ref.current || !prev || prev.ids.size === 0) return;
    if (prev.setKey !== setKey) {
      // Another filter or layout: one brief fade of the list, no per-row motion.
      enter(ref.current, { opacity: 0.5 }, { duration: 'small' });
      return;
    }
    const added = ids.filter((id) => !prev.ids.has(id));
    // A refresh that replaced most rows isn't an "add": leave it alone.
    if (added.length === 0 || added.length > 3) return;
    for (const id of added) {
      const row = ref.current.querySelector(`[data-motion-row="${id.replace(/["\\]/g, "\\$&")}"]`);
      enter(row, { transform: 'translate3d(0,8px,0)', opacity: 0 }, { duration: 'small' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, setKey]);

  return ref;
}
