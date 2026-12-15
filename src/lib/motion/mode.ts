// CP23: whether motion is reduced, live.
//
// CP23B: the motion system is the app's permanent behaviour (CP23A's Current/Proposed switch is gone).
// Reduce Motion follows the system setting (iPhone or computer) *including changes made while the app
// is open*; the click-through demo can also simulate it with `data-reduce-motion="1"` on <html>.
import { useSyncExternalStore } from 'react';
import { DURATION, type DurationName } from './tokens';

const root = () => (typeof document === 'undefined' ? null : document.documentElement);
const QUERY = '(prefers-reduced-motion: reduce)';
const query = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null);

/** Reduce Motion: the system setting, or (demo builds only) the preview's switch. */
export function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (import.meta.env.VITE_DEMO === '1' && root()?.dataset.reduceMotion === '1') return true;
  return !!query()?.matches;
}

/** Demo-only slow playback factor for inspection (always 1 outside the demo build). */
export function motionSpeed(): number {
  if (import.meta.env.VITE_DEMO !== '1') return 1;
  const v = Number(root()?.style.getPropertyValue('--m-speed') || 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
}

export const ms = (name: DurationName) => DURATION[name] * motionSpeed();

// One watcher for the whole app: the system setting (live), plus the demo preview's attributes.
const listeners = new Set<() => void>();
let watching = false;
let lastReduced: boolean | null = null;
const notify = () => {
  const now = reducedMotion();
  const changed = now !== lastReduced;
  lastReduced = now;
  if (changed) listeners.forEach((f) => f());
};

/** Start watching Reduce Motion (idempotent). Called by the first subscriber and by the animation layer. */
export function watchReducedMotion(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  lastReduced = reducedMotion();
  const mq = query();
  if (mq) {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', notify);
    else mq.addListener?.(notify); // older WebKit
  }
  if (import.meta.env.VITE_DEMO === '1' && typeof MutationObserver !== 'undefined' && root()) {
    new MutationObserver(notify).observe(root()!, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  }
}

/** Run `f` whenever Reduce Motion turns on or off. Returns the unsubscribe function. */
export function onReducedMotionChange(f: () => void): () => void {
  watchReducedMotion();
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Reduce Motion, re-rendering when it changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(onReducedMotionChange, reducedMotion, () => true);
}

/** For tests only. */
export function __resetMotionWatchForTests() { watching = false; lastReduced = null; listeners.clear(); }
