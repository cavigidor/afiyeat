import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { computeAchievements } from '@/lib/achievements/compute';
import { fetchAchievementData } from '@/lib/achievements/data';

/** Per signed-in user: another account can never be served this cache entry. */
export const achievementsKey = (userId: string | null | undefined) => ['achievements', userId ?? null] as const;

/** The signed-in person's badge progress, recalculated from their own records. */
export function useAchievements() {
  const { user } = useAuth();
  return useQuery({
    queryKey: achievementsKey(user?.id),
    queryFn: async () => computeAchievements(await fetchAchievementData(user!.id)),
    enabled: !!user,
    staleTime: 30_000,
  });
}
