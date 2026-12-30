import { Link, Navigate } from 'react-router-dom';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQuery } from '@/lib/screenQuery';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Seo } from '@/components/Seo';
import { CollectionCard } from '@/components/picks/OfficialCollections';
import { useAuth } from '@/contexts/AuthContext';
import { isNative } from '@/lib/native';
import { launchRevealEnabled } from '@/components/layout/LaunchReveal';
import { HOME_PATH } from '@/lib/navigation';
import { fetchGuestCollections, GUEST_HOME, guestKeys } from '@/lib/guest';
import { presetsForHomepage } from '@/lib/listPresets';
import type { CollectionStatus } from '@/lib/officialCollections';
import logo from '@/assets/logo.png';

// CP19: the public website homepage - an entrance to the app, not a marketing site. No App Store button
// until there is a real listing.

const HOME_PICKS = 3;

// Every preset, interests and travel first (29 Dec 2026): see presetsForHomepage.
const HOME_PRESETS = presetsForHomepage();

/** Up to three real guest-approved collections. Nothing to show (or no reader yet) -> no section. */
function HomePicks() {
  const { data, isError } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: guestKeys.collections(null, HOME_PICKS),
    queryFn: () => fetchGuestCollections(null, HOME_PICKS, 0),
    retry: false,
  });
  // CP20: guest visibility is rechecked on every read; if a refresh fails, the approval can't be
  // re-verified, so earlier results are not shown.
  if (isError) return null;
  const picks = (data ?? []).slice(0, HOME_PICKS);
  if (!picks.length) return null;
  return (
    <section aria-labelledby="home-picks" className="mt-12 sm:mt-16" data-testid="home-picks">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="home-picks" className="type-title">Afiyeat Picks</h2>
        <Link to={GUEST_HOME} className="type-label inline-flex min-h-11 items-center gap-1 text-primary hover:underline">
          See all <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      <div className="mt-3 grid gap-2.5 md:grid-cols-3">
        {picks.map((c) => (
          <CollectionCard key={c.list_id} collection={{ ...c, status: 'published' as CollectionStatus }} />
        ))}
      </div>
    </section>
  );
}

export default function Index() {
  const { user, loading } = useAuth();

  // The native app opens on "/": redirect during render (not in an effect) so a cold launch never flashes
  // this page. Signed in -> Explore; signed out -> Afiyeat Picks (CP17).
  // (In the demo's launch preview, "/" behaves as on iPhone - see LaunchReveal.)
  if (isNative() || launchRevealEnabled()) {
    if (loading) return null; // the native splash is still covering the webview
    return <Navigate to={user ? HOME_PATH : GUEST_HOME} replace />;
  }
  // On the web a signed-in visitor belongs in the app.
  if (!loading && user) return <Navigate to={HOME_PATH} replace />;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Seo
        title="Afiyeat — Make more out of your everyday life"
        description="Discover new favorites and keep track of what you love: places, travel, books, movies, shows, coffee, wine and more."
        path="/"
      />

      <header className="pt-safe">
        <div className="container flex h-14 items-center justify-between gap-3 sm:h-16">
          <Link to="/" className="active-press flex min-h-11 items-center gap-2">
            <img src={logo} alt="Afiyeat" width={48} height={48} className="h-9 w-9 shrink-0 object-contain sm:h-11 sm:w-11" />
            <span className="font-wordmark text-lg font-semibold sm:text-xl">Afiyeat</span>
          </Link>
          <Button asChild variant="ghost" className="min-h-11">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
      </header>

      <main className="container flex-1 pb-12 sm:pb-20">
        <section className="mx-auto max-w-2xl pt-10 text-center sm:pt-20">
          <h1 className="text-[2.25rem] font-semibold leading-[1.08] tracking-[-0.025em] sm:text-[3.5rem]">
            Make more out of your everyday life.
          </h1>
          <p className="type-body mx-auto mt-4 max-w-md text-muted-foreground sm:text-lg">
            Discover new favorites. Keep track of what you love.
          </p>
          <div className="mt-7 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center">
            <Button asChild size="lg" className="min-h-12 px-7 text-base">
              <Link to={GUEST_HOME}>Start exploring</Link>
            </Button>
            <Button asChild size="lg" variant="secondary" className="min-h-12 px-7 text-base">
              <Link to="/auth?mode=signup">Create an account</Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="home-interests" className="mx-auto mt-14 max-w-5xl sm:mt-20">
          <h2 id="home-interests" className="type-title">Explore your interests</h2>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
            {HOME_PRESETS.map((p) => (
              <li key={p.key}>
                <Link
                  to={`${GUEST_HOME}?preset=${p.key}`}
                  className="active-press flex min-h-12 items-center gap-2.5 rounded-xl bg-secondary px-3 py-2.5 transition-colors hover:bg-secondary/70 lg:min-h-[5.5rem] lg:flex-col lg:justify-center lg:gap-1.5 lg:text-center"
                >
                  <span aria-hidden className="text-xl leading-none lg:text-2xl">{p.icon}</span>
                  <span className="type-label min-w-0 text-foreground lg:leading-tight">{p.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="mx-auto max-w-5xl">
          <HomePicks />
        </div>
      </main>

      <footer className="border-t pb-safe">
        <div className="container flex flex-col items-center gap-1 py-6 sm:flex-row sm:justify-between">
          <nav aria-label="Legal and support" className="flex gap-1">
            {[['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/support', 'Support']].map(([to, label]) => (
              <Link key={to} to={to} className="type-meta inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-foreground">
                {label}
              </Link>
            ))}
          </nav>
          <p className="type-caption">© {new Date().getFullYear()} Afiyeat</p>
        </div>
      </footer>
    </div>
  );
}
