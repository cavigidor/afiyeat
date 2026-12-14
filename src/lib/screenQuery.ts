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

export const useQuery = ((options: Parameters<typeof rqUseQuery>[0], client?: Parameters<typeof rqUseQuery>[1]) => {
  const visible = useContext(ScreenVisibleContext);
  return rqUseQuery({ ...options, subscribed: visible && options.subscribed !== false }, client);
}) as typeof rqUseQuery;

export const useInfiniteQuery = ((options: Parameters<typeof rqUseInfiniteQuery>[0], client?: Parameters<typeof rqUseInfiniteQuery>[1]) => {
  const visible = useContext(ScreenVisibleContext);
  return rqUseInfiniteQuery({ ...options, subscribed: visible && options.subscribed !== false }, client);
}) as typeof rqUseInfiniteQuery;
