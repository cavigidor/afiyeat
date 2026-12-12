import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, RotateCw } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { BadgeArt } from '@/components/achievements/BadgeArt';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { usePassport } from '@/hooks/useAchievements';
import { TIER_NAMES } from '@/lib/achievements/definitions';
import type { PassportStats, WorldStat } from '@/lib/achievements/passport';
import { useNewDesign } from '@/design/design';
import { cn } from '@/lib/utils';

export const MY_PASSPORT_PATH = '/my-passport';
export const MY_PASSPORT_SUBTITLE = 'Your life, one experience at a time.';

function Stat({ value, label, hint }: { value: number | null; label: string; hint?: string }) {
  const newDesign = useNewDesign();
  if (newDesign) {
    // CP16A proposed design: numbers on the page, no box around each.
    return (
      <div className="min-w-0 py-2" data-testid="passport-stat">
        <p className="type-number">{value ?? '–'}</p>
        <p className="type-meta mt-0.5">{label}</p>
        {hint && <p className="type-caption mt-0.5">{hint}</p>}
      </div>
    );
  }
  return (
    <div className="min-w-0 rounded-2xl border bg-card px-3 py-2.5" data-testid="passport-stat">
      <p className="text-2xl font-bold tabular-nums leading-tight">{value ?? '–'}</p>
      <p className="text-xs font-medium leading-snug">{label}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

function World({ title, stat, field, empty }: { title: string; stat: WorldStat; field: string; empty: string }) {
  const hints = stat.available
    ? [
        stat.missing ? `${stat.missing} without ${/^[AEIOU]/.test(field) ? 'an' : 'a'} ${field} yet - add one to count it.` : '',
        stat.unclear ? `${stat.unclear} ${field.toLowerCase()} ${stat.unclear === 1 ? 'value' : 'values'} didn’t name one country.` : '',
        stat.unsupported ? `${stat.unsupported} in My Restaurants can’t hold a ${field} on this version.` : '',
      ].filter(Boolean)
    : [];
  return (
    <div className="py-2.5" data-testid="passport-world">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm font-semibold tabular-nums">{stat.available ? stat.countries.length : 'Unavailable'}</p>
      </div>
      {!stat.available ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{field} details aren’t available on this version yet, so this can’t be counted.</p>
      ) : stat.countries.length ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{stat.countries.join(' · ')}</p>
      ) : (
        <p className="mt-0.5 text-xs text-muted-foreground">{empty}</p>
      )}
      {hints.map((h) => <p key={h} className="mt-0.5 text-[11px] text-muted-foreground">{h}</p>)}
    </div>
  );
}

function Breakdown({ stats }: { stats: PassportStats }) {
  const max = Math.max(1, ...stats.breakdown.map((r) => r.count));
  const newDesign = useNewDesign();
  return (
    <section aria-labelledby="passport-breakdown" className="space-y-2">
      <h2 id="passport-breakdown" className={newDesign ? 'type-section' : 'text-base font-semibold'}>Experiences by type</h2>
      <ul className={newDesign ? 'divide-y border-y border-border' : 'divide-y rounded-2xl border bg-card px-3'}>
        {stats.breakdown.map((r) => (
          <li key={r.preset ?? 'other'}>
            <Link to={r.path} className="flex items-center gap-2.5 py-2.5 active-press" data-testid="passport-breakdown-row">
              <span className="w-6 shrink-0 text-center text-lg" aria-hidden>{r.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm">{r.label}{!r.countsTowardTotals && <span className="text-muted-foreground"> *</span>}</span>
                  <span className="text-sm font-semibold tabular-nums">{r.count}</span>
                </span>
                <span className={cn('mt-1 block overflow-hidden rounded-full bg-muted', newDesign ? 'h-1' : 'h-1.5')} aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(r.count / max) * 100}%` }} />
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {(stats.categoriesOverlap || stats.breakdown.some((r) => !r.countsTowardTotals)) && (
        <p className={newDesign ? 'type-caption' : 'text-[11px] text-muted-foreground'}>
          {stats.categoriesOverlap && 'Something in two list types counts in each of them, but only once in your total. '}
          {stats.breakdown.some((r) => !r.countsTowardTotals) && '* Drinks, wines, beers and bars are shown here but don’t count toward your totals.'}
        </p>
      )}
    </section>
  );
}

/**
 * My Passport (CP13): the signed-in person's own experience statistics. Private: never on public
 * profiles. Derived from the same records and rules as Achievements, refreshed whenever they change.
 */
export default function MyPassport() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/profile');
  const newDesign = useNewDesign();
  const { data, isLoading, isError, refetch, isFetching } = usePassport();

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-5 px-4 pb-24 pt-4 sm:px-6 sm:py-8">
        <div className="flex items-center gap-2">
          <button type="button" onClick={goBack} aria-label="Back" className={newDesign ? '-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press' : '-ml-1.5 rounded-full p-1.5 active-press'}><ArrowLeft className="h-5 w-5" /></button>
          <div className="min-w-0">
            <h1 className={newDesign ? 'type-page-title' : 'text-2xl font-bold leading-tight'}>My Passport</h1>
            {/* CP16A proposed design: the tagline goes; the numbers below say what this is. */}
            {!newDesign && <p className="text-sm text-muted-foreground">{MY_PASSPORT_SUBTITLE}</p>}
          </div>
        </div>

        {authLoading || isLoading ? (
          <div className="flex justify-center py-16" data-testid="passport-loading"><Spinner className="h-6 w-6 animate-spin text-primary" /></div>
        ) : isError || !data ? (
          // A failed read is never shown as zero.
          <div className="rounded-2xl border bg-card px-6 py-10 text-center" data-testid="passport-error">
            <p className="font-medium">Couldn’t load your Passport</p>
            <p className="mt-1 text-sm text-muted-foreground">Your lists are fine - we just couldn’t count them right now.</p>
            <Button variant="outline" className="mt-4 rounded-full" onClick={() => void refetch()} disabled={isFetching}>
              <RotateCw className="mr-1.5 h-4 w-4" />Try again
            </Button>
          </div>
        ) : data.itemsSaved === 0 ? (
          <div className="space-y-3 rounded-2xl border bg-card px-5 py-8 text-center" data-testid="passport-empty">
            <p className="text-4xl" aria-hidden>🧭</p>
            <p className="font-semibold">Your Passport starts with your first save</p>
            <p className="text-sm text-muted-foreground">Save a place, a movie or a book you want to try. Mark it as done when you’ve experienced it, and it shows up here.</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button className="rounded-full" onClick={() => navigate('/explore')}>Explore</Button>
              <Button variant="outline" className="rounded-full" onClick={() => navigate('/my-lists?create=1')}>New list</Button>
              <Button variant="outline" className="rounded-full" onClick={() => navigate('/my-lists?import=1')}>Import a list</Button>
            </div>
          </div>
        ) : (
          <>
            <section aria-label="Totals" className={newDesign ? 'grid grid-cols-2 gap-x-6 border-y border-border py-2' : 'grid grid-cols-2 gap-2'}>
              <Stat value={data.itemsSaved} label="Items saved" />
              <Stat value={data.experiencesCompleted} label="Experiences completed" />
              <Stat value={data.listTypesExplored} label="List types explored" />
              <Stat value={data.countriesVisited.available ? data.countriesVisited.countries.length : null} label="Countries visited" hint={data.countriesVisited.available ? undefined : 'Unavailable on this version'} />
            </section>
            <p className={newDesign ? 'type-caption -mt-2' : '-mt-2 text-[11px] text-muted-foreground'}>
              Counted from what you’ve saved and marked done in Afiyeat. Something saved in two lists counts once. Drinks, wines, beers and bars count as saved but not as completed experiences.
            </p>

            {data.breakdown.length > 0 ? (
              <Breakdown stats={data} />
            ) : (
              <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground" data-testid="passport-no-completed">
                Nothing marked as done yet. When you’ve been somewhere, watched or read something, mark it Been, Watched or Read and it counts here.
              </p>
            )}

            <section aria-labelledby="passport-world" className="space-y-1">
              <h2 id="passport-world" className={newDesign ? 'type-section' : 'text-base font-semibold'}>Around the world</h2>
              <div className={newDesign ? 'divide-y border-y border-border' : 'divide-y rounded-2xl border bg-card px-3'}>
                <World title="Countries visited" stat={data.countriesVisited} field="Country" empty="Mark Travel places as Visited and fill in their Country." />
                <World title="Cuisines explored" stat={data.cuisines} field="Cuisine" empty="Fill in Cuisine on restaurants you’ve been to." />
                <World title="Coffee origins explored" stat={data.coffeeOrigins} field="Origin" empty="Fill in Origin on coffees you’ve tried." />
              </div>
              <p className={newDesign ? 'type-caption' : 'text-[11px] text-muted-foreground'}>Each is counted on its own: a Japanese restaurant adds a cuisine, not a country visited.</p>
            </section>

            <section aria-labelledby="passport-achievements">
              <Link to="/achievements" className={newDesign ? 'flex min-h-[60px] items-center gap-3 border-y border-border py-2 active-press' : 'flex items-center gap-3 rounded-2xl border bg-card p-3 active-press'} data-testid="passport-achievements">
                <div className="min-w-0 flex-1">
                  <h2 id="passport-achievements" className="text-sm font-semibold">Achievements</h2>
                  <p className="text-xs text-muted-foreground">{data.achievements.unlockedFamilies} of {data.achievements.totalFamilies} badges unlocked</p>
                </div>
                {data.achievements.best.length > 0 && (
                  <div className="flex shrink-0 -space-x-2">
                    {data.achievements.best.map((b) => (
                      <span key={b.badge.id} title={`${b.badge.name} · ${TIER_NAMES[b.tier]}`}><BadgeArt emblem={b.badge.emblem} hue={b.badge.hue} tier={b.tier} size={34} /></span>
                    ))}
                  </div>
                )}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </section>

            <p className="text-center text-xs text-muted-foreground">Only you can see your Passport.</p>
          </>
        )}
      </main>
    </div>
  );
}
