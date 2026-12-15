// CP23: whether the proposed motion system is on, and whether motion is reduced.
//
// CP23A: the proposed system runs only in the click-through demo's `--motion` preview, switched by the
// `data-motion="proposed"` attribute on <html>; every other build compiles proposedMotion() to `false`,
// and the proposed CSS (index.css) is scoped to that attribute - so production behaves exactly as before
// until CP23B turns it on.
import { useSyncExternalStore } from 'react';
import { DURATION, type DurationName } from './tokens';

const root = () => (typeof document === 'undefined' ? null : document.documentElement);

/** The proposed motion system is active. Always false outside the demo build (CP23A). */
export function proposedMotion(): boolean {
  if (import.meta.env.VITE_DEMO !== '1') return false;
  return root()?.dataset.motion === 'proposed';
}

/** Reduce Motion: the system setting (iPhone or computer), or the demo preview's switch. */
export function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (import.meta.env.VITE_DEMO === '1' && root()?.dataset.reduceMotion === '1') return true;
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Demo-only slow playback factor for inspection (1 everywhere else). */
export function motionSpeed(): number {
  if (import.meta.env.VITE_DEMO !== '1') return 1;
  const v = Number(root()?.style.getPropertyValue('--m-speed') || 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
}

export const ms = (name: DurationName) => DURATION[name] * motionSpeed();

const listeners = new Set<() => void>();
let observing = false;
function subscribe(l: () => void) {
  listeners.add(l);
  // Only the demo preview ever changes the attribute at run time.
  if (import.meta.env.VITE_DEMO === '1' && !observing && typeof MutationObserver !== 'undefined' && root()) {
    observing = true;
    new MutationObserver(() => listeners.forEach((f) => f())).observe(root()!, { attributes: true, attributeFilter: ['data-motion', 'data-reduce-motion', 'style'] });
  }
  return () => { listeners.delete(l); };
}

/** [proposed, reduced] for components that render differently under the proposed system. */
export function useMotionMode(): { proposed: boolean; reduced: boolean } {
  const proposed = useSyncExternalStore(subscribe, proposedMotion, () => false);
  const reduced = useSyncExternalStore(subscribe, reducedMotion, () => true);
  return { proposed, reduced };
}
