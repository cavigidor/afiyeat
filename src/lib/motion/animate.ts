// CP23: the one way JS-driven motion runs - the Web Animations API, compositor-friendly properties only
// (transform, opacity), cancellable at any moment, and nothing at all when motion is reduced, the
// proposed system is off, or the browser can't animate.
import { proposedMotion, reducedMotion, ms } from './mode';
import { EASE, type DurationName } from './tokens';

const running = new WeakMap<Element, Animation>();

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
  if (!el || !proposedMotion() || typeof (el as HTMLElement).animate !== 'function') return null;
  running.get(el)?.cancel();
  const reduced = reducedMotion();
  if (reduced && !opts.reducedFade) return null;
  const keyframes: Keyframe[] = reduced ? [{ opacity: 0.6 }, { opacity: 1 }] : [from, { transform: 'none', opacity: 1 }];
  const a = (el as HTMLElement).animate(keyframes, {
    duration: reduced ? Math.min(ms('small'), 120) : ms(opts.duration),
    easing: EASE[opts.easing ?? 'out'],
    delay: opts.delay ?? 0,
    fill: 'backwards',
  });
  running.set(el, a);
  a.onfinish = () => { if (running.get(el) === a) running.delete(el); };
  a.oncancel = a.onfinish;
  return a;
}

/** Stop whatever is running on an element (interrupted transitions resolve to their end state). */
export function settle(el: Element | null | undefined) {
  if (!el) return;
  running.get(el)?.cancel();
}
