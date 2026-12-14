import { RotateCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * CP20A (proposed loading): quiet placeholders shaped like the content they stand in for, and failure
 * states that never look like an empty list. No minimum duration: callers swap in real content as soon as
 * it's there. The pulse stops under Reduce Motion.
 */
export function Bone({ className }: { className?: string }) {
  return <div aria-hidden className={cn('rounded-md bg-muted animate-pulse motion-reduce:animate-none', className)} />;
}

/** Rows like ItemRow / list rows: a square thumbnail, a name and a meta line. */
export function RowsSkeleton({ rows = 5, thumb = true }: { rows?: number; thumb?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="divide-y" data-testid="rows-skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[64px] items-center gap-3 py-2.5">
          {thumb && <Bone className="h-12 w-12 shrink-0 rounded-lg" />}
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className={cn('h-4', i % 2 ? 'w-1/2' : 'w-2/3')} />
            <Bone className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Afiyeat Picks collection cards (cover, badge, title, meta). */
export function CollectionCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-2.5" data-testid="collections-skeleton">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
          <Bone className="h-16 w-16 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className="h-3 w-24" />
            <Bone className="h-4 w-3/4" />
            <Bone className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A list's own header (icon, title, summary) above item rows. */
export function ListDetailSkeleton() {
  return (
    <div data-testid="list-detail-skeleton">
      <div className="flex items-center gap-3">
        <Bone className="h-12 w-12 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Bone className="h-6 w-1/2" />
          <Bone className="h-3 w-1/4" />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Bone className="h-9 w-16 rounded-full" />
        <Bone className="h-9 w-20 rounded-full" />
        <Bone className="h-9 w-14 rounded-full" />
      </div>
      <div className="mt-3"><RowsSkeleton /></div>
    </div>
  );
}

/** Explore before the account is known: the search bar, filters and the map area. */
export function ExploreSkeleton() {
  return (
    <div className="container px-4 pt-3" data-testid="explore-skeleton">
      <Bone className="h-11 w-full rounded-xl" />
      <div className="mt-3 flex gap-2">
        {['w-16', 'w-20', 'w-24', 'w-[4.5rem]'].map((w) => <Bone key={w} className={cn('h-9 rounded-full', w)} />)}
      </div>
      <Bone className="mt-3 h-[60vh] w-full rounded-2xl" />
    </div>
  );
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** A request failed: say so (offline or not) and offer a retry. Never an empty list. */
export function LoadFailure({ what, onRetry, className }: { what: string; onRetry: () => void; className?: string }) {
  const offline = isOffline();
  return (
    <div role="alert" className={cn('flex flex-col items-center px-4 py-12 text-center', className)} data-testid="load-failure">
      {offline && <WifiOff className="mb-2 h-6 w-6 text-muted-foreground" aria-hidden />}
      <p className="type-section">{offline ? 'You’re offline' : `Couldn’t load ${what}`}</p>
      <p className="type-meta mt-1 max-w-xs">{offline ? `Connect to the internet to see ${what}.` : 'Check your connection and try again.'}</p>
      <Button variant="secondary" className="mt-4 min-h-11 gap-1.5" onClick={onRetry}>
        <RotateCw className="h-4 w-4" aria-hidden />Try again
      </Button>
    </div>
  );
}

/** Personal content stays on screen when a background refresh fails; this says so, with a retry. */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  const offline = isOffline();
  return (
    <div role="status" className="flex items-center justify-between gap-2 rounded-xl bg-secondary px-3 py-1.5" data-testid="stale-notice">
      <span className="type-meta">{offline ? 'Offline. Showing what’s already loaded.' : 'Couldn’t refresh. Showing what’s already loaded.'}</span>
      <Button variant="ghost" size="sm" className="min-h-11 shrink-0 text-primary" onClick={onRetry}>Retry</Button>
    </div>
  );
}
