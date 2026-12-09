import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { achievementsKey, useAchievements } from '@/hooks/useAchievements';
import { badgeById } from '@/lib/achievements/definitions';
import { reconcileUnlocks, type Unlock } from '@/lib/achievements/seen';
import { ACHIEVEMENT_SOURCES } from '@/lib/achievements/sources';
import { UnlockCelebration } from './UnlockCelebration';

type Queued = Unlock & { userId: string };

/**
 * Keeps achievements current while the app is open and celebrates each newly reached tier once. The
 * first count for an account only records where it stands (no replay of history).
 */
export function AchievementWatcher() {
  const { user } = useAuth();
  const userId = user?.id;
  const queryClient = useQueryClient();
  const { data } = useAchievements();
  // Every queued celebration carries the account it was earned on, and the queue is emptied the moment
  // the account changes (sign-out, switching accounts), so one person's unlock never shows for another.
  const [queue, setQueue] = useState<Queued[]>([]);
  const timer = useRef<number>();

  useEffect(() => {
    setQueue([]);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || (event.action.type !== 'success' && event.action.type !== 'invalidate')) return;
      if (!ACHIEVEMENT_SOURCES.has(String(event.query.queryKey[0]))) return;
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
    if (fresh.length) setQueue((q) => [...q, ...fresh.map((u) => ({ ...u, userId }))]);
  }, [userId, data]);

  const dismiss = useCallback(() => setQueue((q) => (userId ? q.filter((u, i) => i !== q.findIndex((x) => x.userId === userId)) : [])), [userId]);
  const current = userId ? queue.find((u) => u.userId === userId) : undefined;
  const badge = current ? badgeById(current.badgeId) : null;
  if (!current || !badge) return null;
  return <UnlockCelebration key={`${current.badgeId}-${current.tier}`} badge={badge} tier={current.tier} onDismiss={dismiss} />;
}
