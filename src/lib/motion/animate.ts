// CP23: the one way JS-driven motion runs - the Web Animations API, compositor-friendly properties only
// (transform, opacity), cancellable at any moment, and nothing at all when motion is reduced or the
// browser can't animate.
//
// Every animation started here is registered, so it can be settled (cancelled - each one only ever
// animates *from* an offset *to* the element's natural state, so cancelling leaves the final state):
// all of them when Reduce Motion turns on or the app is hidden, those inside a screen that is hidden or
// replaced, or all of them when the route or the signed-in account changes.
import { onReducedMotionChange, reducedMotion, ms } from './mode';
import { EASE, type DurationName } from './tokens';

const byElement = new WeakMap<Element, Animation>();
const live = new Set<Animation>();
let watching = false;
let active = true;

export function setMotionActive(next: boolean) {
  active = next;
  if (typeof document === 'undefined') return;
  document.documentElement.toggleAttribute('data-app-inactive', !next);
  if (!next) settleAll();
}

function watch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  onReducedMotionChange(() => { if (reducedMotion()) settleAll(); });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') settleAll(); });
  }
}

export interface MotionOptions {
  duration: DurationName;
  easing?: keyof typeof EASE;
  delay?: number;
  /** Under Reduce Motion: a minimal opacity change instead of nothing (default: nothing). */
  reducedFade?: boolean;
}

/**
 * Animate an element's transform/opacity from `from` to its natural state. Any animation already running
 * on the element is cancelled first, so rapid changes never queue up. Returns the animation (or null).
 */
export function enter(el: Element | null | undefined, from: Keyframe, opts: MotionOptions): Animation | null {
  if (!el || typeof (el as HTMLElement).animate !== 'function') return null;
  if (!active || document.visibilityState === 'hidden') return null;
  watch();
  byElement.get(el)?.cancel();
  const reduced = reducedMotion();
  if (reduced && !opts.reducedFade) return null;
  const keyframes: Keyframe[] = reduced ? [{ opacity: 0.6 }, { opacity: 1 }] : [from, { transform: 'none', opacity: 1 }];
  const a = (el as HTMLElement).animate(keyframes, {
    duration: reduced ? Math.min(ms('small'), 120) : ms(opts.duration),
    easing: EASE[opts.easing ?? 'out'],
    delay: opts.delay ?? 0,
    fill: 'backwards',
  });
  byElement.set(el, a);
  live.add(a);
  const done = () => { live.delete(a); if (byElement.get(el) === a) byElement.delete(el); };
  a.onfinish = done;
  a.oncancel = done;
  return a;
}

/** Stop whatever is running on an element (interrupted transitions resolve to their end state). */
export function settle(el: Element | null | undefined) {
  if (!el) return;
  byElement.get(el)?.cancel();
}

/** Settle every running animation (Reduce Motion turned on, app hidden, route or account change). */
export function settleAll(except?: Element | null) {
  for (const a of [...live]) {
    const target = (a.effect as KeyframeEffect | null)?.target ?? null;
    if (except && target && (target === except || except.contains(target))) continue;
    a.cancel();
  }
}

/** Settle the animations running inside `container` (a screen being hidden or replaced). */
export function settleWithin(container: Element | null | undefined) {
  if (!container) return;
  for (const a of [...live]) {
    const target = (a.effect as KeyframeEffect | null)?.target ?? null;
    if (target && (target === container || container.contains(target))) a.cancel();
  }
}

/** How many animations are running (tests and the acceptance run). */
export const runningMotionCount = () => live.size;
