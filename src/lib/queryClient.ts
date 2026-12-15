import { focusManager, QueryClient } from '@tanstack/react-query';
import { setMotionActive } from './motion/animate';
import { isNative } from '@/lib/native';

/**
 * The app's one query cache (memory only - nothing private is persisted; AccountBoundary clears it on
 * any account change).
 *
 * CP20 / CP20.1 foreground refresh, as approved:
 * - Returning to the app refetches stale data on the screen being looked at. Hidden persistent tabs
 *   don't listen while hidden (lib/screenQuery), so they aren't refreshed; they revalidate when shown.
 * - One source of "came back": the app's active state on iPhone, page visibility on the web - never
 *   both - and only on a real inactive -> active change, so overlapping events refresh once.
 * - Explore's Apple Maps searches are never repeated just because the app came back. Saved places'
 *   Apple details come from the 15-minute in-memory copy in lib/appleMaps, so a refresh within that
 *   window asks Apple for nothing.
 * - Nothing polls, and nothing refreshes while the app is in the background.
 */

/** Queries that search Apple Maps (or Afiyeat's Apple-backed discovery), never refreshed on return. */
export const NO_FOREGROUND_REFRESH = new Set(['explore-poi', 'explore-area-name', 'discovery-places', 'official-item-place']);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data doesn't need to be refetched every single time a component
      // remounts (e.g. switching tabs) - treat it as fresh for a minute so
      // navigation shows cached data instantly instead of a full spinner.
      staleTime: 60 * 1000,
      gcTime: 10 * 60 * 1000,
      // Only stale queries on the visible screen refetch on return: a quiet top-up.
      refetchOnWindowFocus: (query) => !NO_FOREGROUND_REFRESH.has(String(query.queryKey[0])),
      // CP20.1: requests are attempted even when the device says it's offline, so a first load offline
      // ends as a failure ("You're offline", Try again) instead of waiting silently as "pending", which
      // screens could mistake for an empty result. Coming back online refetches what failed.
      networkMode: 'always',
      refetchOnReconnect: true,
      refetchInterval: false,
      retry: 1,
    },
  },
});

/**
 * Wires the single "came back to the app" source into TanStack Query, replacing its own page-visibility
 * listener. Returns a cleanup for tests.
 */
export function installForegroundRefresh(): () => void {
  focusManager.setEventListener((setFocused) => {
    let active: boolean | null = null;
    const report = (now: boolean) => {
      if (now === active) return; // a repeat of the same state (overlapping events) does nothing
      active = now;
      setMotionActive(now);
      setFocused(now);
    };

    if (import.meta.env.VITE_DEMO === '1') {
      Object.assign(window, { __qaActivity: report });
    }
    if (isNative()) {
      // Hold the WebGL lifecycle until Capacitor reports initial activity.
      setFocused(false);
      let remove: (() => void) | undefined;
      let stopped = false;
      void import('@capacitor/app')
        .then(({ App }) => {
          const handle = App.addListener('appStateChange', ({ isActive }) => { if (!stopped) report(isActive); });
          // A lifecycle event always outranks an older initial state read.
          const initial = (now: boolean) => {
            if (!stopped && active === null) report(now);
          };
          if (App.getState) void App.getState().then(({ isActive }) => {
            initial(isActive);
          }).catch(() => initial(!document.hidden));
          else initial(!document.hidden);
          return handle;
        })
        .then((handle) => { if (stopped) void handle.remove(); else remove = () => void handle.remove(); })
        .catch(() => { if (!stopped && active === null) report(!document.hidden); });
      return () => { stopped = true; remove?.(); };
    }

    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => report(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  });
  return () => focusManager.setEventListener(() => undefined);
}

/**
 * CP20.1: for reads whose access depends on someone else's settings or on membership (guest pages,
 * shared lists, other people's profiles and lists, shared links). Always revalidated when a screen
 * shows them, and dropped from memory as soon as no screen uses them, so earlier results can't be
 * shown again later without a fresh access check. Spread into the query's options.
 */
export const PERMISSION_GATE = { staleTime: 0, gcTime: 0, meta: { permissionGate: true } } as const;
