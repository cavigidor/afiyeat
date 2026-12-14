import { focusManager, QueryClient } from '@tanstack/react-query';
import { isNative } from '@/lib/native';

/**
 * The app's one query cache (memory only - nothing private is persisted; AccountBoundary clears it on
 * any account change).
 *
 * CP20 foreground refresh: coming back to the app refetches what's on screen once it is older than a
 * minute, while the screen keeps showing what it has (personal content) or hides it if access can't be
 * re-verified (guest/shared content, see QueryBoundary's hideOnError).
 */
const NO_FOREGROUND_REFRESH = new Set(['explore-poi', 'explore-area-name', 'official-item-place']);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data doesn't need to be refetched every single time a component
      // remounts (e.g. switching tabs) - treat it as fresh for a minute so
      // navigation shows cached data instantly instead of a full spinner.
      staleTime: 60 * 1000,
      gcTime: 10 * 60 * 1000,
      // Only stale queries (older than staleTime) refetch on return, so this is a quiet top-up. Apple Maps
      // searches (Explore's map area and place lookups) are not repeated just because the app came back.
      refetchOnWindowFocus: (query) => !NO_FOREGROUND_REFRESH.has(String(query.queryKey[0])),
      retry: 1,
    },
  },
});

/** On iPhone, the app returning to the foreground counts as focus (the web view may not report it). */
export function installForegroundRefresh(): () => void {
  if (!isNative()) return () => undefined;
  let remove: (() => void) | undefined;
  let cancelled = false;
  void import('@capacitor/app')
    .then(({ App }) => App.addListener('appStateChange', ({ isActive }) => focusManager.setFocused(isActive)))
    .then((handle) => { if (cancelled) void handle.remove(); else remove = () => void handle.remove(); })
    .catch(() => undefined);
  return () => { cancelled = true; remove?.(); };
}
