// My Passport (CP13): the person's own experience statistics, worked out from the same records and the
// same rules as Achievements (compute.ts) - one identity rule, one completion rule, one country rule.
// Nothing here is stored; it's recalculated from what is saved right now.
import { presetForIcon } from '@/lib/listPresets';
import { presetByKey } from '@/lib/quickSave';
import {
  computeAchievements,
  countryStats,
  experiencesOf,
  NOT_FOR_COMPLETION_BADGES,
  qualifiesForCompletion,
  type AchievementData,
  type AchievementResult,
  type Experience,
} from './compute';
import { coffeeOrigin, cuisineCountry, travelCountry } from './normalize';

/** How each preset's completed things are described. */
export const COMPLETED_LABEL: Record<string, string> = {
  restaurants: 'Restaurants tried',
  coffee_shops: 'Cafés visited',
  bars_nightlife: 'Bars visited',
  things_to_do: 'Activities completed',
  stores: 'Stores visited',
  travel: 'Travel destinations visited',
  movies: 'Movies watched',
  shows: 'Shows finished',
  books: 'Books read',
  coffee_beans: 'Coffees tried',
  wines: 'Wines tried',
  beers: 'Beers tried',
  drinks: 'Drinks tried',
  concerts: 'Concerts seen',
};

export interface BreakdownRow {
  /** Preset key, or null for older lists made before presets. */
  preset: string | null;
  label: string;
  icon: string;
  count: number;
  /** Drinks, wines, beers and bars are shown but don't count toward the totals. */
  countsTowardTotals: boolean;
  /** Where to open the person's lists of this kind. */
  path: string;
}

export interface WorldStat {
  /** False when the detail field doesn't exist on this backend: shown as unavailable, never as 0. */
  available: boolean;
  countries: string[];
  /** Completed things without the detail filled in. */
  missing: number;
  /** Details that didn't name exactly one country. */
  unclear: number;
  /** CP26.1: details that name a multi-country region on purpose ("Middle East"): never counted as a country. */
  regional?: number;
  /** Where the field can't be held at all (My Restaurants without its details table). */
  unsupported?: number;
}

export interface PassportStats {
  itemsSaved: number;
  experiencesCompleted: number;
  listTypesExplored: number;
  countriesVisited: WorldStat;
  cuisines: WorldStat;
  coffeeOrigins: WorldStat;
  breakdown: BreakdownRow[];
  /** True when one thing is in more than one list type, so category totals add up to more than the total. */
  categoriesOverlap: boolean;
  achievements: { unlockedFamilies: number; totalFamilies: number; best: AchievementResult['badges'] };
}

const distinct = (xs: Experience[]) => new Set(xs.map((x) => x.key)).size;

function listPath(data: AchievementData, done: Experience[], preset: string | null): string {
  const lists = data.lists.filter((l) => (presetForIcon(l.icon)?.key ?? null) === preset);
  const inMyRestaurants = done.some((x) => x.preset === preset && x.source === 'restaurants');
  if (inMyRestaurants && lists.length === 0) return '/my-list';
  if (!inMyRestaurants && lists.length === 1) return `/my-lists/${lists[0].id}`;
  return '/my-lists';
}

export function computePassport(data: AchievementData, achievements: AchievementResult = computeAchievements(data)): PassportStats {
  const all = experiencesOf(data);
  const done = all.filter((x) => x.completed);
  const counted = done.filter(qualifiesForCompletion);

  // Per preset: distinct things completed (every preset, shown; only qualifying ones feed the totals).
  const byPreset = new Map<string | null, Set<string>>();
  for (const x of done) byPreset.set(x.preset, (byPreset.get(x.preset) ?? new Set()).add(x.key));
  const breakdown: BreakdownRow[] = [...byPreset.entries()]
    .map(([preset, keys]) => {
      const p = presetByKey(preset);
      return {
        preset,
        label: preset ? COMPLETED_LABEL[preset] ?? `${p?.label ?? preset} completed` : 'Other lists',
        icon: p?.icon ?? '📋',
        count: keys.size,
        countsTowardTotals: !preset || !NOT_FOR_COMPLETION_BADGES.has(preset),
        path: listPath(data, done, preset),
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // A thing completed under two presets (say, a museum in Travel and in Things to Do) is one experience.
  const presetsPerKey = new Map<string, Set<string | null>>();
  for (const x of done) presetsPerKey.set(x.key, (presetsPerKey.get(x.key) ?? new Set()).add(x.preset));
  const categoriesOverlap = [...presetsPerKey.values()].some((s) => s.size > 1);

  const detailsAvailable = data.values !== null;
  const inPreset = (p: string) => done.filter((x) => x.preset === p);
  const LIST_ONLY = new Set<Experience['source']>(['list']);
  const world = (xs: Experience[], field: string, read: (v: unknown) => string | null, sources: Set<Experience['source']>, unsupported = 0): WorldStat => {
    if (!detailsAvailable) return { available: false, countries: [], missing: 0, unclear: 0 };
    const r = countryStats(xs, field, read, sources);
    return { available: true, countries: r.found, missing: r.missing, unclear: r.unclear, ...(r.regional ? { regional: r.regional } : {}), ...(unsupported ? { unsupported } : {}) };
  };
  const cuisineSources = new Set<Experience['source']>(data.restaurantValues ? ['list', 'restaurants'] : ['list']);
  const restaurantsWithoutCuisineField = data.restaurantValues ? 0 : inPreset('restaurants').filter((x) => x.source === 'restaurants').length;

  const best = achievements.badges.filter((b) => b.tier > 0).sort((a, b) => b.tier - a.tier || b.progress - a.progress).slice(0, 3);

  return {
    itemsSaved: distinct(all),
    experiencesCompleted: distinct(counted),
    listTypesExplored: new Set(counted.map((x) => x.preset).filter((p): p is string => !!p)).size,
    countriesVisited: world(inPreset('travel'), 'c_country', travelCountry, LIST_ONLY),
    cuisines: world(inPreset('restaurants'), 'c_cuisine', cuisineCountry, cuisineSources, restaurantsWithoutCuisineField),
    coffeeOrigins: world(inPreset('coffee_beans'), 'c_origin', coffeeOrigin, LIST_ONLY),
    breakdown,
    categoriesOverlap,
    achievements: { unlockedFamilies: achievements.unlockedFamilies, totalFamilies: achievements.badges.length, best },
  };
}
