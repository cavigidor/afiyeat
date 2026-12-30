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
    if (!fresh.length) return;
    // A badge that climbs again before its celebration is dismissed shows its newest tier only.
    setQueue((q) => {
      const next = q.filter((u) => u.userId !== userId || !fresh.some((f) => f.badgeId === u.badgeId));
      return [...next, ...fresh.map((u) => ({ ...u, userId }))];
    });
  }, [userId, data]);

  // Everything earned for this account and not yet dismissed is shown as one celebration (the first badge,
  // then "and N more"). Dismissing removes exactly the unlocks that were on screen, by identity, so a
  // repeated or late dismiss can never skip an unlock that arrived afterwards and was never seen.
  const shown = userId ? queue.filter((u) => u.userId === userId) : [];
  const shownKeys = shown.map(unlockKey).join('|');
  const dismiss = useCallback(() => {
    const keys = new Set(shownKeys.split('|'));
    setQueue((q) => q.filter((u) => u.userId !== userId || !keys.has(unlockKey(u))));
  }, [shownKeys, userId]);
  const items = shown.flatMap((u) => {
    const b = badgeById(u.badgeId);
    return b ? [{ badge: b, tier: u.tier, key: unlockKey(u) }] : [];
  });
  if (!items.length) return null;
  const [first, ...more] = items;
  return <UnlockCelebration key={first.key} badge={first.badge} tier={first.tier} more={more} onDismiss={dismiss} />;
}

const unlockKey = (u: Unlock) => `${u.badgeId}-${u.tier}`;
