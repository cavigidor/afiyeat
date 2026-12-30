import { RotateCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * CP20 native-feeling loading: quiet placeholders shaped like the content they stand in for, and failure
 * states that never look like an empty list or zero. No minimum duration: real content replaces them as
 * soon as it's there. The pulse stops under Reduce Motion.
 */
import type { ReactNode } from 'react';

/** The parts of a TanStack query result the loading states need. */
export interface QueryLike {
  isLoading: boolean;
  isError: boolean;
  /** 0 until the query has succeeded at least once. */
  dataUpdatedAt: number;
  refetch: () => unknown;
  /** 'paused' = waiting for a connection: never an empty result (CP20.1). */
  fetchStatus?: 'fetching' | 'paused' | 'idle';
}

/**
 * Where a query stands, for screens to tell apart loading, a failed first load (never "empty"), and a
 * failed refresh of content already shown (keep it, say so). `pending` covers waiting for the account.
 */
export function loadPhase(q: QueryLike, pending = false): { phase: 'loading' | 'failed' | 'ready'; refreshFailed: boolean } {
  const paused = q.fetchStatus === 'paused';
  if (paused && !q.dataUpdatedAt) return { phase: 'failed', refreshFailed: false }; // offline first load
  if (pending || q.isLoading) return { phase: 'loading', refreshFailed: false };
  if (q.isError && !q.dataUpdatedAt) return { phase: 'failed', refreshFailed: false };
  return { phase: 'ready', refreshFailed: q.isError || paused };
}

/**
 * The common case in one place: skeleton while loading, an error with Try again if the first load
 * failed, otherwise the content - with a small notice if a background refresh failed (personal content
 * only; permission-dependent screens must hide content instead, see `hideOnError`).
 */
export function QueryBoundary({ query, pending, what, skeleton, hideOnError, children }: {
  query: QueryLike;
  pending?: boolean;
  what: string;
  skeleton: ReactNode;
  /** Guest/shared content: a failed refresh can't re-verify access, so show the failure, not old data. */
  hideOnError?: boolean;
  children: ReactNode;
}) {
  const { phase, refreshFailed } = loadPhase(query, pending);
  if (phase === 'loading') return <>{skeleton}</>;
  if (phase === 'failed' || (hideOnError && (query.isError || query.fetchStatus === 'paused'))) {
    return <LoadFailure what={what} onRetry={() => void query.refetch()} />;
  }
  return (
    <>
      {refreshFailed && <div className="mb-2"><StaleNotice onRetry={() => void query.refetch()} /></div>}
      {children}
    </>
  );
}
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

/** A stats page (My Passport, Achievements): a headline number, a grid of tiles, then rows. */
export function StatsSkeleton({ tiles = 4 }: { tiles?: number }) {
  return (
    <div className="space-y-5" role="status" aria-label="Loading" data-testid="stats-skeleton">
      <div className="space-y-2">
        <Bone className="h-9 w-28" />
        <Bone className="h-3 w-40" />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {Array.from({ length: tiles }, (_, i) => <Bone key={i} className="h-20 rounded-2xl" />)}
      </div>
      <RowsSkeleton rows={3} thumb={false} />
    </div>
  );
}

/** A profile: avatar and counts, then a card of fields. */
export function ProfileSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading" data-testid="profile-skeleton">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
        <Bone className="h-20 w-20 rounded-full sm:h-24 sm:w-24" />
        <div className="flex gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex min-w-[4.5rem] flex-col items-center gap-1.5">
              <Bone className="h-6 w-8" />
              <Bone className="h-3 w-14" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2">
            <Bone className="h-3 w-20" />
            <Bone className="h-10 w-full" />
          </div>
        ))}
      </div>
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
export function StaleNotice({ onRetry, message }: { onRetry: () => void; message?: string }) {
  const offline = isOffline();
  return (
    <div role="status" className="flex items-center justify-between gap-2 rounded-xl bg-secondary px-3 py-1.5" data-testid="stale-notice">
      <span className="type-meta">{message ?? (offline ? 'Offline. Showing what’s already loaded.' : 'Couldn’t refresh. Showing what’s already loaded.')}</span>
      <Button variant="ghost" size="sm" className="min-h-11 shrink-0 text-primary" onClick={onRetry}>Retry</Button>
    </div>
  );
}

/** A number that isn't known yet (loading or failed): never shown as 0. */
export function StatValue({ value, known, className }: { value: number | string; known: boolean; className?: string }) {
  if (known) return <span className={className}>{value}</span>;
  return (
    <span className={cn('inline-block h-[1em] w-6 rounded-md bg-muted align-middle animate-pulse motion-reduce:animate-none', className)} data-testid="stat-pending">
      <span className="sr-only">Not loaded</span>
    </span>
  );
}

/** Work whose progress can't be measured: a moving segment (a dim full bar under Reduce Motion). */
export function IndeterminateBar({ className }: { className?: string }) {
  return (
    <div className={cn('h-1 overflow-hidden rounded-full bg-muted', className)} aria-hidden>
      <div className="h-full w-1/3 rounded-full bg-primary/70 animate-indeterminate motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" data-indeterminate />
    </div>
  );
}
