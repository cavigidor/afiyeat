import { createContext, useContext } from 'react';
import { useInfiniteQuery as rqUseInfiniteQuery, useQuery as rqUseQuery } from '@tanstack/react-query';

/**
 * CP20.1: which screen is on view. PersistentTabs keeps hidden tabs mounted (to keep their state and
 * scroll position) and wraps them in `false`. Queries under a hidden tab stay in the cache but stop
 * listening (`subscribed: false`), so:
 * - returning to the app refreshes only the visible screen, not every hidden tab;
 * - when a tab is shown again its stale data is revalidated, while its state and scroll stay put.
 * The app imports useQuery / useInfiniteQuery from here, not from '@tanstack/react-query'.
 */
export const ScreenVisibleContext = createContext(true);

export const useScreenVisible = () => useContext(ScreenVisibleContext);

// Never hand a caller protected data while its authorization is uncertain.
// Only explicitly gated reads change. Personal queries retain stale-while-refresh.
function guarded<T extends { fetchStatus: string; isError: boolean }>(result: T, gated: boolean) {
  if (!gated) return result;
  const checking = result.fetchStatus !== 'idle';
  return checking || result.isError
    ? { ...result, data: undefined, isLoading: checking }
    : result;
}

export const useQuery = ((options: Parameters<typeof rqUseQuery>[0], client?: Parameters<typeof rqUseQuery>[1]) => {
  const visible = useContext(ScreenVisibleContext);
  return guarded(rqUseQuery({ ...options, subscribed: visible && options.subscribed !== false }, client), options.meta?.permissionGate === true);
}) as typeof rqUseQuery;

export const useInfiniteQuery = ((options: Parameters<typeof rqUseInfiniteQuery>[0], client?: Parameters<typeof rqUseInfiniteQuery>[1]) => {
  const visible = useContext(ScreenVisibleContext);
  return guarded(rqUseInfiniteQuery({ ...options, subscribed: visible && options.subscribed !== false }, client), options.meta?.permissionGate === true);
}) as typeof rqUseInfiniteQuery;
