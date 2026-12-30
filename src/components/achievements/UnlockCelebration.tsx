import { useCallback, useEffect, useRef, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { BadgeArt } from './BadgeArt';
import { TIER_NAMES, type BadgeDef, type Tier } from '@/lib/achievements/definitions';
import { hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';

const TIER_TEXT: Record<Tier, string> = { 0: '', 1: 'text-[#9A5B2E]', 2: 'text-slate-500', 3: 'text-[#B7791F]', 4: 'text-violet-600' };

export interface CelebrationMore {
  badge: BadgeDef;
  tier: Tier;
}

/** How long the celebration stays before it dismisses itself. */
export const CELEBRATION_AUTO_DISMISS_MS = 6000;

/**
 * The moment a new mastery tier is earned: the badge rises in with a soft burst, its name and tier, and
 * can be dismissed at once (Nice!, the close button, a tap outside the card, or Escape). With reduced
 * motion it simply appears. Haptics where the device supports them.
 *
 * Tiers reached at the same moment (an import, a bulk change) are shown together: the first badge, then
 * "and N more". One Nice! dismisses the whole group, so the button never looks as if it did nothing.
 *
 * It renders in its own layer on <body> and keeps working while a sheet or dialog is open. Those layers
 * switch off pointer events on the page and treat a press outside them as "close me", so the celebration
 * switches pointer events back on for itself and keeps its presses and Escape from reaching them: an open
 * editor is never closed (or its typing lost) by dismissing a badge. Dismissing is idempotent: however
 * many ways it fires together (button, backdrop, timer, Escape), it closes exactly once.
 */
export function UnlockCelebration({ badge, tier, more = [], onDismiss }: { badge: BadgeDef; tier: Tier; more?: CelebrationMore[]; onDismiss: () => void }) {
  const closed = useRef(false);
  const latest = useRef(onDismiss);
  latest.current = onDismiss;
  const niceRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    latest.current();
  }, []);

  useEffect(() => {
    void hapticSuccess();
    niceRef.current?.focus({ preventScroll: true });
    // Capture on window runs before an open sheet's own Escape handling on the document.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    // One timer per celebration: a group that grows while showing doesn't restart it.
    const auto = window.setTimeout(close, CELEBRATION_AUTO_DISMISS_MS);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.clearTimeout(auto);
    };
  }, [close]);

  const dismiss = (e: SyntheticEvent) => {
    e.stopPropagation();
    close();
  };
  const shield = (e: SyntheticEvent) => e.stopPropagation();

  const extra = more.length;
  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${badge.name} ${TIER_NAMES[tier]} unlocked`}
      data-unlock-celebration=""
      style={{ pointerEvents: 'auto' }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
      onClick={dismiss}
      onPointerDown={shield}
      onMouseDown={shield}
      onTouchStart={shield}
      onFocus={shield}
    >
      <div
        data-motion-celebrate="card"
        className="relative w-full max-w-xs rounded-3xl bg-card px-6 pb-6 pt-8 text-center shadow-2xl motion-safe:animate-in motion-safe:zoom-in-90 motion-safe:slide-in-from-bottom-4 motion-safe:duration-300"
        onClick={shield}
      >
        <button type="button" aria-label="Close" onClick={dismiss} className="absolute right-3 top-3 rounded-full p-1.5 text-muted-foreground active-press">
          <X className="h-4 w-4" />
        </button>
        <div className="relative mx-auto h-32 w-32">
          <span aria-hidden data-motion-celebrate="ring" className="absolute inset-0 rounded-full bg-primary/15 motion-safe:animate-ping motion-safe:[animation-iteration-count:2]" />
          <span data-motion-celebrate="badge" className="relative block motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:spin-in-12 motion-safe:duration-500">
            <BadgeArt emblem={badge.emblem} hue={badge.hue} tier={tier} size={128} />
          </span>
        </div>
        <p className="type-label mt-4">{extra ? `${extra + 1} new badge tiers` : 'New badge tier'}</p>
        <h2 className="mt-1 type-title">{badge.name}</h2>
        <p className={cn('text-base font-semibold', TIER_TEXT[tier])}>{TIER_NAMES[tier]}</p>
        {extra > 0 && (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="celebration-more">
            and {extra} more: {more.map((m) => `${m.badge.name} ${TIER_NAMES[m.tier]}`).join(', ')}
          </p>
        )}
        <button ref={niceRef} type="button" onClick={dismiss} className="mt-5 h-11 w-full rounded-full bg-primary text-sm font-semibold text-primary-foreground active-press">
          Nice!
        </button>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}
