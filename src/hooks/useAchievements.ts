import { useQuery } from '@/lib/screenQuery';
import { useAuth } from '@/contexts/AuthContext';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { fetchAchievementData } from '@/lib/achievements/data';
import { computePassport } from '@/lib/achievements/passport';
import { computeWorld } from '@/lib/globe/world';
import { computeGeoWorld } from '@/lib/globe/geoWorld';
import { useGeoCatalog } from './useGeoCatalog';
import { useCallback } from 'react';
// Returns null in every real build; only the demo build's `?globe` preview supplies synthetic records.
import { globePreviewData } from '@/lib/globe/previewHooks';

/**
 * Per signed-in user: another account can never be served this cache entry. It holds the person's own
 * records (one batched, paged read); Achievements and My Passport (CP13) both derive from this one
 * entry, so they share one fetch, always agree, and refresh together when it's invalidated.
 */
export const achievementsKey = (userId: string | null | undefined) => ['achievements', userId ?? null] as const;

const selectAchievements = (d: AchievementData) => computeAchievements(d);
const selectPassport = (d: AchievementData) => computePassport(d);
const selectWorld = (d: AchievementData) => computeWorld(d);

function useAchievementData<T>(select: (d: AchievementData) => T, fresh = false) {
  const { user } = useAuth();
  return useQuery({
    queryKey: achievementsKey(user?.id),
    queryFn: () => (import.meta.env.VITE_DEMO === '1' && globePreviewData()) || fetchAchievementData(user!.id),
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

/**
 * My World (CP22B): the globe's countries and their items - the same records, the same single request as
 * My Passport and Achievements, so they always agree and refresh together.
 */
export function useMyWorld() {
  return useAchievementData(selectWorld);
}

/**
 * CP26: My World by place (countries, regions, multi-country regions) for Travel, Cuisines, Coffee and Wines,
 * from the same single request. Null until the geography has loaded.
 */
export function useMyGeoWorld() {
  const cat = useGeoCatalog();
  const select = useCallback((d: AchievementData) => (cat ? computeGeoWorld(d, cat) : null), [cat]);
  return useAchievementData(select);
}
