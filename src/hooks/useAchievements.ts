import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { fetchAchievementData } from '@/lib/achievements/data';
import { computePassport } from '@/lib/achievements/passport';

/**
 * Per signed-in user: another account can never be served this cache entry. It holds the person's own
 * records (one batched, paged read); Achievements and My Passport (CP13) both derive from this one
 * entry, so they share one fetch, always agree, and refresh together when it's invalidated.
 */
export const achievementsKey = (userId: string | null | undefined) => ['achievements', userId ?? null] as const;

const selectAchievements = (d: AchievementData) => computeAchievements(d);
const selectPassport = (d: AchievementData) => computePassport(d);

function useAchievementData<T>(select: (d: AchievementData) => T, fresh = false) {
  const { user } = useAuth();
  return useQuery({
    queryKey: achievementsKey(user?.id),
    queryFn: () => fetchAchievementData(user!.id),
    enabled: !!user,
    staleTime: 30_000,
    // Surprise Me re-reads on opening, so nothing deleted or completed elsewhere can still be picked.
    refetchOnMount: fresh ? 'always' : true,
    select,
  });
}
const raw = (d: AchievementData) => d;

/** The signed-in person's badge progress, recalculated from their own records. */
export function useAchievements() {
  return useAchievementData(selectAchievements);
}

/** My Passport: the signed-in person's own experience statistics (same records, same rules). */
export function usePassport() {
  return useAchievementData(selectPassport);
}

/** Surprise Me (CP14): the same records, read again when it opens. */
export function useSurpriseRecords() {
  return useAchievementData(raw, true);
}
