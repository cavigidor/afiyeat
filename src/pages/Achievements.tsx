import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, RotateCw, Trophy } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { useAchievements } from '@/hooks/useAchievements';
import { supabase } from '@/integrations/supabase/client';
import { BadgeArt } from '@/components/achievements/BadgeArt';
import { BadgeDetailSheet } from '@/components/achievements/BadgeDetailSheet';
import { TIER_NAMES, type BadgeDef } from '@/lib/achievements/definitions';
import type { BadgeProgress } from '@/lib/achievements/compute';
import { recentlyEarned } from '@/lib/achievements/seen';
import { presetForIcon } from '@/lib/listPresets';
import { explorePath } from '@/lib/exploreFilters';
import { useNewDesign } from '@/design/design';
import { cn } from '@/lib/utils';

/** Where a badge's button goes: the person's list of that kind, else somewhere to find some. */
function actionFor(badge: BadgeDef, lists: { id: string; icon: string | null }[]): { label: string; path: string } {
  if (badge.id === 'explorer') return { label: 'Explore', path: '/explore' };
  if (badge.group === 'general') return { label: 'Open Lists', path: '/my-lists' };
  const own = lists.find((l) => presetForIcon(l.icon)?.key === badge.presetKey);
  if (own) return { label: 'Open your list', path: `/my-lists/${own.id}` };
  if (badge.presetKey === 'restaurants') return { label: 'Open My Restaurants', path: '/my-list' };
  if (['coffee_shops', 'travel', 'things_to_do'].includes(badge.presetKey!)) return { label: 'Find some on Explore', path: explorePath(badge.presetKey!) };
  return { label: 'Start a list', path: `/my-lists?create=${badge.presetKey}` };
}

function Tile({ p, onOpen }: { p: BadgeProgress; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${p.badge.name}, ${p.tier ? TIER_NAMES[p.tier] : 'locked'}`}
      className="flex min-w-0 flex-col items-center gap-1 rounded-2xl p-2 text-center active-press hover:bg-muted/50"
    >
      <BadgeArt emblem={p.badge.emblem} hue={p.badge.hue} tier={p.tier} size={64} />
      <span className="w-full truncate text-xs font-semibold leading-tight">{p.badge.name}</span>
      <span className="text-[11px] leading-tight text-muted-foreground">
        {!p.available ? 'Not tracked yet' : p.tier ? TIER_NAMES[p.tier] : `${p.count} / ${p.badge.thresholds[0]}`}
      </span>
      {p.available && p.tier < 4 && (
        <span className="mt-0.5 h-1 w-12 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className="block h-full rounded-full bg-primary/80" style={{ width: `${Math.round(p.progress * 100)}%` }} />
        </span>
      )}
    </button>
  );
}

/**
 * Achievements (CP6): every badge family in a compact grid - general first, then by list type - with
 * overall progress and what was earned lately. Private to the person: nothing here is shown to others.
 */
export default function Achievements() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/profile');
  const newDesign = useNewDesign();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, isError, refetch, isFetching } = useAchievements();
  const [openId, setOpenId] = useState<string | null>(params.get('badge'));

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);
  useEffect(() => setOpenId(params.get('badge')), [params]);

  const lists = useQuery({
    queryKey: ['explore-own-lists', user?.id],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('custom_lists').select('id, icon').eq('user_id', user!.id).order('created_at', { ascending: false });
      if (error) throw error;
      return rows ?? [];
    },
    enabled: !!user,
  });

  const featured = useMemo(() => {
    if (!data || !user) return null;
    const recent = recentlyEarned(user.id).map((r) => data.badges.find((b) => b.badge.id === r.badgeId)).filter((b): b is BadgeProgress => !!b && b.tier > 0);
    const best = [...data.badges].filter((b) => b.tier > 0).sort((a, b) => b.tier - a.tier || b.progress - a.progress);
    return { title: recent.length ? 'Recently earned' : 'Your best', items: (recent.length ? recent : best).slice(0, 3) };
  }, [data, user]);

  const open = data?.badges.find((b) => b.badge.id === openId) ?? null;
  const openBadge = (id: string | null) => {
    setOpenId(id);
    const next = new URLSearchParams(params);
    if (id) next.set('badge', id);
    else next.delete('badge');
    setParams(next, { replace: true });
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-5 px-4 py-4 sm:px-6 sm:py-8">
        <div className="flex items-center gap-2">
          <button type="button" onClick={goBack} aria-label="Back" className={newDesign ? '-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press' : '-ml-1.5 rounded-full p-1.5 active-press'}><ArrowLeft className="h-5 w-5" /></button>
          <h1 className={newDesign ? 'type-page-title' : 'text-2xl font-bold'}>Achievements</h1>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner className="h-6 w-6 animate-spin text-primary" /></div>
        ) : isError || !data ? (
          // A failed read is never shown as zero progress.
          <div className="rounded-2xl border bg-card px-6 py-10 text-center">
            <p className="font-medium">Couldn’t load your progress</p>
            <p className="mt-1 text-sm text-muted-foreground">Your badges are fine - we just couldn’t count them right now.</p>
            <Button variant="outline" className="mt-4 rounded-full" onClick={() => void refetch()} disabled={isFetching}>
              <RotateCw className="mr-1.5 h-4 w-4" />Try again
            </Button>
          </div>
        ) : (
          <>
            <section aria-label="Overall progress" className={newDesign ? 'flex items-center gap-4' : 'flex items-center gap-4 rounded-2xl border bg-card p-4'}>
              {!newDesign && <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Trophy className="h-6 w-6" /></span>}
              <div className="min-w-0 flex-1">
                {newDesign ? (
                  // CP16A proposed design: the number leads; no card, no decorative icon tile.
                  <p className="flex items-baseline gap-2">
                    <span className="type-number">{data.unlockedFamilies}<span className="text-muted-foreground"> / {data.badges.length}</span></span>
                    <span className="type-body">badges unlocked</span>
                  </p>
                ) : (
                  <p className="font-semibold">{data.unlockedFamilies} of {data.badges.length} badges unlocked</p>
                )}
                <p className={newDesign ? 'type-meta mt-0.5' : 'text-xs text-muted-foreground'}>{data.tiersEarned} of {data.totalTiers} tiers earned</p>
                <div className={cn('overflow-hidden rounded-full bg-muted', newDesign ? 'mt-2 h-1.5' : 'mt-1.5 h-2')} role="progressbar" aria-label="Overall progress" aria-valuemin={0} aria-valuemax={data.totalTiers} aria-valuenow={data.tiersEarned}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(data.tiersEarned / data.totalTiers) * 100}%` }} />
                </div>
              </div>
            </section>

            {data.unlockedFamilies === 0 ? (
              <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
                Mark things as done in your lists - Been, Watched, Read, Visited - to earn your first badges. Everything you’ve already done counts.
              </p>
            ) : featured && featured.items.length > 0 ? (
              <section aria-label={featured.title} className="space-y-2">
                <h2 className={newDesign ? 'type-section' : 'text-base font-semibold'}>{featured.title}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {featured.items.map((p) => (
                    <button key={p.badge.id} type="button" onClick={() => openBadge(p.badge.id)}
                      className={cn('flex min-w-0 flex-col items-center gap-1 px-1.5 py-2.5 text-center active-press', newDesign ? 'rounded-lg hover:bg-muted' : 'rounded-2xl border bg-card')}>
                      <BadgeArt emblem={p.badge.emblem} hue={p.badge.hue} tier={p.tier} size={48} />
                      <span className="w-full truncate text-xs font-semibold">{p.badge.name}</span>
                      <span className="text-[11px] text-muted-foreground">{TIER_NAMES[p.tier]}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {(['general', 'preset'] as const).map((group) => (
              <section key={group} aria-label={group === 'general' ? 'General' : 'By list type'} className="space-y-2">
                <h2 className={newDesign ? 'type-section' : 'text-base font-semibold'}>{group === 'general' ? 'General' : 'By list type'}</h2>
                {/* CP16A proposed design: the badge art is the visual; no box around the grid. */}
                <div className={newDesign ? '-mx-1.5 grid grid-cols-3 gap-1 sm:grid-cols-4' : 'grid grid-cols-3 gap-1 rounded-2xl border bg-card p-2 sm:grid-cols-4'}>
                  {data.badges.filter((b) => b.badge.group === group).map((p) => <Tile key={p.badge.id} p={p} onOpen={() => openBadge(p.badge.id)} />)}
                </div>
              </section>
            ))}

            <p className={newDesign ? 'type-caption text-center' : 'text-center text-xs text-muted-foreground'}>Only you can see your achievements.</p>
          </>
        )}
      </main>

      <BadgeDetailSheet
        progress={open}
        onClose={() => openBadge(null)}
        action={open ? actionFor(open.badge, lists.data ?? []) : null}
      />
    </div>
  );
}

