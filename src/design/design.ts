// CP16A: which visual design is showing.
//
// Production: always 'current' - nothing sets data-design, so every component renders exactly as before.
// The demo preview (npm run build:demo / the design preview launcher) sets <html data-design="..."> from
// its switcher before the first render. Components that change structure (not just colour, type and
// spacing, which come from the scoped tokens in tokens.css) read it with useDesign().
//
// CP16B plan: the approved design becomes the default tokens in index.css, the 'current' branches are
// deleted, and this file goes away.
import { useSyncExternalStore } from 'react';

export type DesignId = 'current' | 'host' | 'satoshi';
export const DESIGNS: { id: DesignId; label: string; note: string }[] = [
  { id: 'current', label: 'Current', note: 'Afiyeat today (Poppins, chili red)' },
  { id: 'host', label: 'Host Grotesk', note: 'Forest, ink and paper - Host Grotesk' },
  { id: 'satoshi', label: 'Satoshi', note: 'Forest, ink and paper - Satoshi' },
];

const read = (): DesignId => {
  if (typeof document === 'undefined') return 'current';
  const d = document.documentElement.dataset.design;
  return d === 'host' || d === 'satoshi' ? d : 'current';
};

const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  if (!observer && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => listeners.forEach((l) => l()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-design'] });
  }
  return () => { listeners.delete(fn); };
};

/** The design on screen: 'current' everywhere except the design preview. */
export function useDesign(): DesignId {
  return useSyncExternalStore(subscribe, read, () => 'current');
}

/** True for either of the proposed designs (they share structure; only the typeface differs). */
export function useNewDesign(): boolean {
  return useDesign() !== 'current';
}
