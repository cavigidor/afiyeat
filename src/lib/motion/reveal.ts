// CP23: content revealed by a tap (an expanded section, more fields) settles in: a short fade and a few
// pixels of movement, no height animation across the content. Closing is immediate. Nothing moves when the
// section is simply open from the start.
import { useLayoutEffect, useRef } from 'react';
import { enter } from './animate';

export function useRevealOnOpen<T extends HTMLElement>(open: boolean, byTap: boolean) {
  const ref = useRef<T | null>(null);
  const was = useRef(open);
  useLayoutEffect(() => {
    const opened = open && !was.current;
    was.current = open;
    if (opened && byTap) enter(ref.current, { transform: 'translate3d(0,-6px,0)', opacity: 0 }, { duration: 'small' });
  }, [open, byTap]);
  return ref;
}
