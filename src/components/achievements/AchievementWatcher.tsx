import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { achievementsKey, useAchievements } from '@/hooks/useAchievements';
import { badgeById } from '@/lib/achievements/definitions';
import { reconcileUnlocks, type Unlock } from '@/lib/achievements/seen';
import { UnlockCelebration } from './UnlockCelebration';

/**
 * Lists whose changes can move a badge: adding, completing, editing details, deleting, Undo. Every screen
 * already refreshes these after a change, so listening here recalculates achievements after all of them
 * without touching each save path.
 */
const RELEVANT = new Set([
  'custom_list_items', 'custom_list_values', 'custom_lists', 'custom_list_item_counts', 'restaurants', 'restaurant_count', 'explore-my-saved',
]);

/**
 * Keeps achievements current while the app is open and celebrates each newly reached tier once. The
 * first count for an account only records where it stands (no replay of history).
 */
export function AchievementWatcher() {
  const { user } = useAuth();
  const userId = user?.id;
  const queryClient = useQueryClient();
  const { data } = useAchievements();
  const [queue, setQueue] = useState<Unlock[]>([]);
  const timer = useRef<number>();

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      if (!RELEVANT.has(String(event.query.queryKey[0]))) return;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: achievementsKey(userId) }), 1200);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer.current);
    };
  }, [queryClient, userId]);

  useEffect(() => {
    if (!userId || !data) return;
    const fresh = reconcileUnlocks(userId, data.badges);
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, [userId, data]);

  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);
  const current = queue[0];
  const badge = current ? badgeById(current.badgeId) : null;
  if (!current || !badge) return null;
  return <UnlockCelebration key={`${current.badgeId}-${current.tier}`} badge={badge} tier={current.tier} onDismiss={dismiss} />;
}
