// Achievements (CP6): every badge family, as data. A new badge is a new entry here (a metric computed in
// compute.ts, four thresholds, words and an emblem) - no separate implementation per badge.

export type Tier = 0 | 1 | 2 | 3 | 4; // 0 = locked
export const TIER_NAMES = ['Locked', 'Bronze', 'Silver', 'Gold', 'Master'] as const;

export type MetricId =
  | 'completed' | 'saved' | 'presetsWithFive'
  | 'restaurantsTried' | 'cuisineCountries' | 'cafesVisited' | 'coffeeOrigins' | 'countriesVisited'
  | 'moviesWatched' | 'showsFinished' | 'booksRead' | 'activitiesDone';

/** Which emblem sits in the middle of the badge (drawn in BadgeArt). */
export type Emblem = 'compass' | 'bookmark' | 'palette' | 'utensils' | 'globe' | 'coffee' | 'bean' | 'plane' | 'film' | 'tv' | 'book' | 'mountain';

export interface BadgeDef {
  id: string;
  group: 'general' | 'preset';
  name: string;
  /** The preset whose lists earn it (preset badges). */
  presetKey?: string;
  metric: MetricId;
  /** Bronze, Silver, Gold, Master. */
  thresholds: [number, number, number, number];
  /** What is counted, for "12 / 25 restaurants". */
  unit: { one: string; many: string };
  description: string;
  howTo: string;
  emblem: Emblem;
  /** Hue of the emblem's field (the frame's metal comes from the tier). */
  hue: string;
  /** Uses an item detail (Cuisine, Country, Origin): progress needs that detail filled in. */
  detail?: { key: string; label: string };
}

export const BADGES: BadgeDef[] = [
  // ---- General
  {
    id: 'explorer', group: 'general', name: 'Explorer', metric: 'completed', thresholds: [10, 50, 150, 500],
    unit: { one: 'experience', many: 'experiences' }, emblem: 'compass', hue: '#2A5C9A',
    description: 'Different experiences you’ve actually had, across all your lists.',
    howTo: 'Mark things as done in any list - Been, Watched, Read, Visited, Done. Something in two lists counts once. Drinks, wines, beers and bars aren’t counted.',
  },
  {
    id: 'collector', group: 'general', name: 'Collector', metric: 'saved', thresholds: [25, 100, 250, 1000],
    unit: { one: 'item', many: 'items' }, emblem: 'bookmark', hue: '#AD1457',
    description: 'Different things saved in your lists right now, wishlist included.',
    howTo: 'Save places and things you want to remember. Removing an item removes it from your count.',
  },
  {
    id: 'renaissance', group: 'general', name: 'Renaissance', metric: 'presetsWithFive', thresholds: [2, 4, 6, 10],
    unit: { one: 'list type', many: 'list types' }, emblem: 'palette', hue: '#6A3FA0',
    description: 'List types (Restaurants, Books, Travel…) where you’ve completed at least 5 different things.',
    howTo: 'Branch out: complete 5 things in a list type to make it count. Drinks, wines, beers and bars aren’t counted.',
  },
  // ---- Preset
  {
    id: 'foodie', group: 'preset', presetKey: 'restaurants', name: 'Foodie', metric: 'restaurantsTried', thresholds: [10, 25, 100, 250],
    unit: { one: 'restaurant', many: 'restaurants' }, emblem: 'utensils', hue: '#D2452B',
    description: 'Different restaurants you’ve been to.',
    howTo: 'Mark restaurants as Been (or Been There in My Restaurants). Each branch of a chain counts on its own.',
  },
  {
    id: 'around_the_world', group: 'preset', presetKey: 'restaurants', name: 'Around the World', metric: 'cuisineCountries', thresholds: [5, 10, 25, 50],
    unit: { one: 'cuisine country', many: 'cuisine countries' }, emblem: 'globe', hue: '#00897B',
    description: 'Countries whose food you’ve tried - Italian in Chicago counts for Italy.',
    howTo: 'Fill in Cuisine on restaurants you’ve been to, with one country’s cuisine (Italian, Turkish, Japanese…). “Asian” or “Fusion” can’t count for one country.',
    detail: { key: 'c_cuisine', label: 'Cuisine' },
  },
  {
    id: 'cafe_hopper', group: 'preset', presetKey: 'coffee_shops', name: 'Café Hopper', metric: 'cafesVisited', thresholds: [5, 15, 50, 100],
    unit: { one: 'café', many: 'cafés' }, emblem: 'coffee', hue: '#8D6E63',
    description: 'Different cafés you’ve been to.',
    howTo: 'Mark cafés as Been in a Coffee Shops list.',
  },
  {
    id: 'bean_explorer', group: 'preset', presetKey: 'coffee_beans', name: 'Bean Explorer', metric: 'coffeeOrigins', thresholds: [3, 5, 10, 20],
    unit: { one: 'origin country', many: 'origin countries' }, emblem: 'bean', hue: '#7A4E2D',
    description: 'Countries the coffees you’ve tried were grown in.',
    howTo: 'Mark coffees as Tried and fill in Origin with where it was grown (Ethiopia, Colombia…) - not the roaster. Blends don’t count.',
    detail: { key: 'c_origin', label: 'Origin' },
  },
  {
    id: 'globetrotter', group: 'preset', presetKey: 'travel', name: 'Globetrotter', metric: 'countriesVisited', thresholds: [3, 10, 25, 50],
    unit: { one: 'country', many: 'countries' }, emblem: 'plane', hue: '#2A5C9A',
    description: 'Different countries you’ve visited.',
    howTo: 'Mark Travel items as Visited and fill in their Country. Planned trips don’t count yet.',
    detail: { key: 'c_country', label: 'Country' },
  },
  {
    id: 'cinephile', group: 'preset', presetKey: 'movies', name: 'Cinephile', metric: 'moviesWatched', thresholds: [10, 50, 150, 500],
    unit: { one: 'movie', many: 'movies' }, emblem: 'film', hue: '#3949AB',
    description: 'Different movies you’ve watched.', howTo: 'Mark movies as Watched.',
  },
  {
    id: 'series_master', group: 'preset', presetKey: 'shows', name: 'Series Master', metric: 'showsFinished', thresholds: [5, 15, 30, 75],
    unit: { one: 'show', many: 'shows' }, emblem: 'tv', hue: '#5E35B1',
    description: 'Different shows you’ve finished.', howTo: 'Mark shows as Finished (still Watching doesn’t count yet).',
  },
  {
    id: 'bookworm', group: 'preset', presetKey: 'books', name: 'Bookworm', metric: 'booksRead', thresholds: [5, 15, 50, 100],
    unit: { one: 'book', many: 'books' }, emblem: 'book', hue: '#455A64',
    description: 'Different books you’ve read.', howTo: 'Mark books as Read.',
  },
  {
    id: 'adventurer', group: 'preset', presetKey: 'things_to_do', name: 'Adventurer', metric: 'activitiesDone', thresholds: [5, 15, 30, 75],
    unit: { one: 'activity', many: 'activities' }, emblem: 'mountain', hue: '#E07A3F',
    description: 'Different activities and experiences you’ve done.', howTo: 'Mark things as Done in a Things to Do list.',
  },
];

export const badgeById = (id: string | null | undefined) => BADGES.find((b) => b.id === id) ?? null;

export function tierFor(count: number, thresholds: BadgeDef['thresholds']): Tier {
  let t: Tier = 0;
  thresholds.forEach((min, i) => {
    if (count >= min) t = (i + 1) as Tier;
  });
  return t;
}

/** The next threshold to reach, or null at Master. */
export function nextThreshold(count: number, thresholds: BadgeDef['thresholds']): number | null {
  return thresholds.find((min) => count < min) ?? null;
}

/** Progress from the current tier's threshold to the next (0-1); 1 at Master. */
export function progressToNext(count: number, thresholds: BadgeDef['thresholds']): number {
  const tier = tierFor(count, thresholds);
  if (tier === 4) return 1;
  const from = tier === 0 ? 0 : thresholds[tier - 1];
  const to = thresholds[tier];
  return Math.max(0, Math.min(1, (count - from) / (to - from)));
}
