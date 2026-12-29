import { GrowingFill } from '@/components/motion/GrowingFill';
import { Check, Info } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { BadgeArt } from './BadgeArt';
import { TIER_NAMES, type Tier } from '@/lib/achievements/definitions';
import { nextMilestoneText, unitFor } from '@/lib/achievements/text';
import type { BadgeProgress } from '@/lib/achievements/compute';
import { cn } from '@/lib/utils';

interface BadgeDetailSheetProps {
  progress: BadgeProgress | null;
  onClose: () => void;
  /** Where the badge's action goes (its list, Explore...). */
  action?: { label: string; path: string } | null;
}

export function BadgeDetailSheet({ progress: p, onClose, action }: BadgeDetailSheetProps) {
  const navigate = useNavigate();
  return (
    <Sheet open={!!p} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-3xl px-5 pb-8 pt-3 sm:mx-auto sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
        {p && (
          <div className="space-y-5" data-testid="badge-detail">
            <div className="flex flex-col items-center text-center">
              <BadgeArt emblem={p.badge.emblem} hue={p.badge.hue} tier={p.tier} size={112} />
              <SheetTitle className="mt-3 type-title">{p.badge.name}</SheetTitle>
              <p className={cn('text-sm font-semibold', p.tier ? 'text-primary' : 'text-muted-foreground')}>
                {p.tier ? TIER_NAMES[p.tier] : 'Locked'}
              </p>
              <SheetDescription className="mt-1.5 max-w-xs">{p.badge.description}</SheetDescription>
            </div>

            {p.available ? (
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">{p.count} {unitFor(p, p.count)}</span>
                  <span className="text-muted-foreground">{nextMilestoneText(p)}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${p.badge.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.progress * 100)}>
                  <GrowingFill fraction={Math.round(p.progress * 100) / 100} className="transition-[width] duration-500" />
                </div>
              </div>
            ) : null}

            {p.note && (
              <p className="flex gap-2 rounded-xl bg-muted/70 px-3 py-2.5 text-sm text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{p.note}</span>
              </p>
            )}

            <section aria-label="Tiers" className="space-y-1">
              <h3 className="text-sm font-semibold">Tiers</h3>
              <ol className="divide-y rounded-2xl border bg-card">
                {p.badge.thresholds.map((min, i) => {
                  const tier = (i + 1) as Tier;
                  const earned = p.tier >= tier;
                  return (
                    <li key={tier} className="flex items-center gap-3 px-3 py-2.5">
                      <BadgeArt emblem={p.badge.emblem} hue={p.badge.hue} tier={tier} size={40} preview={!earned} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{TIER_NAMES[tier]}</span>
                        <span className="block text-xs text-muted-foreground">{min} {min === 1 ? p.badge.unit.one : p.badge.unit.many}</span>
                      </span>
                      {earned && <Check className="h-4 w-4 text-primary" aria-label="Earned" />}
                    </li>
                  );
                })}
              </ol>
            </section>

            {p.found && p.found.length > 0 && (
              <section aria-label="Counted" className="space-y-1.5">
                <h3 className="text-sm font-semibold">Counted so far</h3>
                <div className="flex flex-wrap gap-1.5">
                  {p.found.map((c) => <span key={c} className="rounded-full border bg-card px-2.5 py-1 text-xs">{c}</span>)}
                </div>
              </section>
            )}

            <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">How to earn it: </span>{p.badge.howTo}</p>

            {action && (
              <Button className="h-11 w-full rounded-full" onClick={() => { onClose(); navigate(action.path); }}>
                {action.label}
              </Button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
