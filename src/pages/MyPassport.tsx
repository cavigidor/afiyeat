import { lazy, Suspense, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, RotateCw } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { StaleNotice, StatsSkeleton } from '@/components/loading/LoadStates';
import { BadgeArt } from '@/components/achievements/BadgeArt';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { usePassport } from '@/hooks/useAchievements';
import { TIER_NAMES } from '@/lib/achievements/definitions';
import type { PassportStats, WorldStat } from '@/lib/achievements/passport';

export const MY_PASSPORT_PATH = '/my-passport';

// CP22A: My World is previewed with synthetic data in the click-through demo only (`?globe`). VITE_DEMO is a
// build-time constant, so production builds contain neither the preview nor the globe until CP22B.
const MyWorldPreview = import.meta.env.VITE_DEMO === '1' ? lazy(() => import('@/demo/globePreview/MyWorldPreview')) : null;
function globePreviewOn(): boolean {
  if (import.meta.env.VITE_DEMO !== '1') return false;
  try { return localStorage.getItem('afiyeat-demo-globe-preview') === '1'; } catch { return false; }
}
export const MY_PASSPORT_SUBTITLE = 'Your life, one experience at a time.';

function Stat({ value, label, hint }: { value: number | null; label: string; hint?: string }) {
  // CP16: numbers on the page, no box around each.
  return (
    <div className="min-w-0 py-2" data-testid="passport-stat">
      <p className="type-number">{value ?? '–'}</p>
      <p className="type-meta mt-0.5">{label}</p>
      {hint && <p className="type-caption mt-0.5">{hint}</p>}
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
      {hints.map((h) => <p key={h} className="mt-0.5 type-caption">{h}</p>)}
    </div>
  );
}

function Breakdown({ stats }: { stats: PassportStats }) {
  const max = Math.max(1, ...stats.breakdown.map((r) => r.count));
  return (
    <section aria-labelledby="passport-breakdown" className="space-y-2">
      <h2 id="passport-breakdown" className="type-section">Experiences by type</h2>
      <ul className="divide-y border-y border-border">
        {stats.breakdown.map((r) => (
          <li key={r.preset ?? 'other'}>
            <Link to={r.path} className="flex items-center gap-2.5 py-2.5 active-press" data-testid="passport-breakdown-row">
              <span className="w-6 shrink-0 text-center text-lg" aria-hidden>{r.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm">{r.label}{!r.countsTowardTotals && <span className="text-muted-foreground"> *</span>}</span>
                  <span className="text-sm font-semibold tabular-nums">{r.count}</span>
                </span>
                <span className="mt-1 block overflow-hidden rounded-full bg-muted h-1" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(r.count / max) * 100}%` }} />
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {(stats.categoriesOverlap || stats.breakdown.some((r) => !r.countsTowardTotals)) && (
        <p className="type-caption">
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
  const { data, isLoading, isError, refetch, isFetching } = usePassport();

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-5 px-4 pb-24 pt-4 sm:px-6 sm:py-8">
        <div className="flex items-center gap-2">
          <button type="button" onClick={goBack} aria-label="Back" className="-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press"><ArrowLeft className="h-5 w-5" /></button>
          <div className="min-w-0">
            <h1 className="type-page-title">My Passport</h1>
            {/* CP16: no tagline here; the numbers below say what this is. */}
          </div>
        </div>

        {MyWorldPreview && globePreviewOn() && (
          <Suspense fallback={null}><MyWorldPreview /></Suspense>
        )}

        {isError && data && <StaleNotice onRetry={() => void refetch()} />}
        {authLoading || isLoading ? (
          <div data-testid="passport-loading"><StatsSkeleton /></div>
        ) : !data ? (
          // A failed read is never shown as zero.
          <div className="px-2 py-12 text-center" data-testid="passport-error">
            <p className="type-section">Couldn’t load your Passport</p>
            <p className="type-body mt-1 text-muted-foreground">Your lists are fine - we just couldn’t count them right now.</p>
            <Button variant="outline" className="mt-4" onClick={() => void refetch()} disabled={isFetching}>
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
            <section aria-label="Totals" className="grid grid-cols-2 gap-x-6 border-y border-border py-2">
              <Stat value={data.itemsSaved} label="Items saved" />
              <Stat value={data.experiencesCompleted} label="Experiences completed" />
              <Stat value={data.listTypesExplored} label="List types explored" />
              <Stat value={data.countriesVisited.available ? data.countriesVisited.countries.length : null} label="Countries visited" hint={data.countriesVisited.available ? undefined : 'Unavailable on this version'} />
            </section>
            <p className="type-caption -mt-2">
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
              <h2 id="passport-world" className="type-section">Around the world</h2>
              <div className="divide-y border-y border-border">
                <World title="Countries visited" stat={data.countriesVisited} field="Country" empty="Mark Travel places as Visited and fill in their Country." />
                <World title="Cuisines explored" stat={data.cuisines} field="Cuisine" empty="Fill in Cuisine on restaurants you’ve been to." />
                <World title="Coffee origins explored" stat={data.coffeeOrigins} field="Origin" empty="Fill in Origin on coffees you’ve tried." />
              </div>
              <p className="type-caption">Each is counted on its own: a Japanese restaurant adds a cuisine, not a country visited.</p>
            </section>

            <section aria-labelledby="passport-achievements">
              <Link to="/achievements" className="flex min-h-[60px] items-center gap-3 border-y border-border py-2 active-press" data-testid="passport-achievements">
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
