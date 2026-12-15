import { useEffect } from 'react';
import { X } from 'lucide-react';
import { BadgeArt } from './BadgeArt';
import { TIER_NAMES, type BadgeDef, type Tier } from '@/lib/achievements/definitions';
import { hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';

const TIER_TEXT: Record<Tier, string> = { 0: '', 1: 'text-[#9A5B2E]', 2: 'text-slate-500', 3: 'text-[#B7791F]', 4: 'text-violet-600' };

/**
 * The moment a new mastery tier is earned: the badge rises in with a soft burst, its name and tier, and
 * can be dismissed at once (tap anywhere, the close button or Escape). With reduced motion it simply
 * appears. Haptics where the device supports them.
 */
export function UnlockCelebration({ badge, tier, onDismiss }: { badge: BadgeDef; tier: Tier; onDismiss: () => void }) {
  useEffect(() => {
    void hapticSuccess();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDismiss();
    window.addEventListener('keydown', onKey);
    const auto = window.setTimeout(onDismiss, 6000);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(auto);
    };
  }, [onDismiss]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${badge.name} ${TIER_NAMES[tier]} unlocked`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
      onClick={onDismiss}
    >
      <div
        data-motion-celebrate="card"
        className="relative w-full max-w-xs rounded-3xl bg-card px-6 pb-6 pt-8 text-center shadow-2xl motion-safe:animate-in motion-safe:zoom-in-90 motion-safe:slide-in-from-bottom-4 motion-safe:duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" aria-label="Close" onClick={onDismiss} className="absolute right-3 top-3 rounded-full p-1.5 text-muted-foreground active-press">
          <X className="h-4 w-4" />
        </button>
        <div className="relative mx-auto h-32 w-32">
          <span aria-hidden data-motion-celebrate="ring" className="absolute inset-0 rounded-full bg-primary/15 motion-safe:animate-ping motion-safe:[animation-iteration-count:2]" />
          <span data-motion-celebrate="badge" className="relative block motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:spin-in-12 motion-safe:duration-500">
            <BadgeArt emblem={badge.emblem} hue={badge.hue} tier={tier} size={128} />
          </span>
        </div>
        <p className="type-label mt-4">New badge tier</p>
        <h2 className="mt-1 type-title">{badge.name}</h2>
        <p className={cn('text-base font-semibold', TIER_TEXT[tier])}>{TIER_NAMES[tier]}</p>
        <button type="button" onClick={onDismiss} className="mt-5 h-11 w-full rounded-full bg-primary text-sm font-semibold text-primary-foreground active-press">
          Nice!
        </button>
      </div>
    </div>
  );
}
