// Achievements (CP6): progress, worked out from the person's own records every time - nothing about
// badges is stored on the server. Pure functions: the same records always give the same progress.
import { presetForIcon } from '@/lib/listPresets';
import type { ItemValues } from '@/lib/itemDetails';
import { BADGES, nextThreshold, progressToNext, tierFor, type BadgeDef, type MetricId, type Tier } from './definitions';
import { coffeeOrigin, cuisineCountry, isMultiCountryRegion, travelCountry } from './normalize';

export interface RestaurantRow {
  id: string; name: string; address: string | null; latitude: number | null; longitude: number | null;
  apple_place_id: string | null; place_id: string | null; category: string | null; status: string;
}
export interface ListRow { id: string; icon: string | null; name?: string }
export interface StatusRow { id: string; list_id: string; name: string }
export interface ItemRow {
  id: string; list_id: string; name: string; address: string | null; latitude: number | null; longitude: number | null;
  apple_place_id: string | null; status_id: string | null;
}

export interface AchievementData {
  restaurants: RestaurantRow[];
  lists: ListRow[];
  statuses: StatusRow[];
  items: ItemRow[];
  /** item id -> its details (Cuisine, Country, Origin...). Null when item details don't exist on this backend. */
  values: Record<string, ItemValues> | null;
  /** My Restaurants id -> its details (Cuisine). Null/absent when that table doesn't exist on this backend. */
  restaurantValues?: Record<string, ItemValues> | null;
}

/**
 * "Done" comes from the shared status vocabulary (CP15, src/lib/statusMeaning.ts): each preset's own
 * completed status, the classic "Done", and plain words like "Seen" and "Went". A status the person named
 * themselves ("Loved it", "Seen it") isn't assumed to mean done - so it's never counted by mistake. The
 * same rule is used by My Passport, Surprise Me and the Apple Notes import.
 */
export { isDoneStatus } from '@/lib/statusMeaning';
import { isDoneStatus } from '@/lib/statusMeaning';

/** Where a My Restaurants place belongs, from its Apple category only (never its name). */
export function restaurantPreset(category: string | null): string {
  if (category === 'Cafe') return 'coffee_shops';
  if (category && ['Nightlife', 'Brewery', 'Winery', 'Distillery'].includes(category)) return 'bars_nightlife';
  return 'restaurants';
}

/**
 * Text for telling two saved things apart: case and punctuation ignored, accents on Latin letters folded
 * (Amélie = Amelie), every other script kept as written - so 千と千尋の神隠し, Трудно быть богом and
 * नमस्ते stay distinct titles. Numbers (a year saved as 2001) become their digits.
 */
export function identityText(s: unknown): string {
  if (typeof s === 'number') return Number.isFinite(s) ? String(s) : '';
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}
const n = identityText;
const coord = (lat: number | null, lng: number | null) => (lat != null && lng != null ? `${lat.toFixed(4)},${lng.toFixed(4)}` : '');

/**
 * One identity per real place: its Apple Place ID; else an older place id; else its name plus where it is.
 * Two branches of a chain have different IDs or addresses, so they stay two places.
 */
function placeKey(r: { id: string; name: string; address: string | null; latitude: number | null; longitude: number | null; apple_place_id: string | null; place_id?: string | null }) {
  if (r.apple_place_id) return `apple:${r.apple_place_id}`;
  if (r.place_id) return `pid:${r.place_id}`;
  const where = n(r.address) || coord(r.latitude, r.longitude);
  // Nothing to tell it apart by (a name of only emoji or punctuation, no address): keep it on its own.
  if (!n(r.name) && !where) return `row:${r.id}`;
  return `place:${n(r.name)}|${where}`;
}

const PLACE_PRESETS = new Set(['restaurants', 'coffee_shops', 'bars_nightlife', 'things_to_do', 'stores', 'travel']);

/** One identity per real thing for books and media: the most reliable detail there is, else its name. */
function itemKey(preset: string | null, item: ItemRow, v: ItemValues) {
  const text = (k: string) => n(v[k]);
  // Conservative: an item whose name has no letters or digits is never merged with another one.
  if (!n(item.name) && !(preset && PLACE_PRESETS.has(preset)) && !item.apple_place_id && !item.address && item.latitude == null) return `row:${item.id}`;
  if (preset === null) return item.apple_place_id || item.address || item.latitude != null ? placeKey(item) : `item:${n(item.name)}`;
  if (PLACE_PRESETS.has(preset)) return placeKey(item);
  switch (preset) {
    case 'books': {
      const isbn = String(v.c_isbn ?? '').replace(/[^0-9xX]/g, '');
      return isbn.length >= 10 ? `isbn:${isbn.toUpperCase()}` : `book:${n(item.name)}|${text('c_author')}`;
    }
    case 'movies': return `movie:${n(item.name)}|${text('c_year')}`;
    case 'shows': return `show:${n(item.name)}`;
    case 'coffee_beans': return `bean:${n(item.name)}|${text('c_roaster')}`;
    case 'wines': return `wine:${n(item.name)}|${text('c_vintage')}`;
    case 'beers': return `beer:${n(item.name)}|${text('c_brewery')}`;
    case 'concerts': return `concert:${n(item.name)}|${text('c_event_date')}`;
    default: return `${preset}:${n(item.name)}`;
  }
}

/** One saved thing, wherever it is saved. */
export interface Experience {
  key: string;
  preset: string | null;
  completed: boolean;
  values: ItemValues;
  source: 'restaurants' | 'list';
  /** The saved row this came from (CP14 Surprise Me opens it; nothing is copied). */
  ref: { id: string; listId: string | null; name: string; address: string | null; status: string | null };
}

export function experiencesOf(data: AchievementData): Experience[] {
  const listPreset = new Map(data.lists.map((l) => [l.id, presetForIcon(l.icon)?.key ?? null]));
  const statusName = new Map(data.statuses.map((s) => [s.id, s.name]));
  const listIds = new Set(data.lists.map((l) => l.id));
  return [
    ...data.restaurants.map((r): Experience => ({
      key: placeKey(r), preset: restaurantPreset(r.category), completed: r.status === 'went_to',
      values: data.restaurantValues?.[r.id] ?? {}, source: 'restaurants',
      ref: { id: r.id, listId: null, name: r.name, address: r.address, status: r.status === 'to_go' ? 'Want to Go' : r.status === 'went_to' ? 'Been' : null },
    })),
    ...data.items.filter((i) => listIds.has(i.list_id)).map((i): Experience => {
      const preset = listPreset.get(i.list_id) ?? null;
      const values = data.values?.[i.id] ?? {};
      const status = (i.status_id && statusName.get(i.status_id)) || null;
      return {
        key: itemKey(preset, i, values), preset, completed: isDoneStatus(status), values, source: 'list',
        ref: { id: i.id, listId: i.list_id, name: i.name, address: i.address, status },
      };
    }),
  ];
}

export interface BadgeProgress {
  badge: BadgeDef;
  count: number;
  tier: Tier;
  /** The next threshold, or null at Master. */
  next: number | null;
  /** 0-1 towards the next tier. */
  progress: number;
  /** False when the data this badge needs doesn't exist on this backend: shown as unavailable, not as 0. */
  available: boolean;
  /** Help to make progress count (e.g. "3 restaurants you've been to have no cuisine"). */
  note?: string;
  /** The countries counted, for the country badges. */
  found?: string[];
}

const distinct = (xs: Experience[]) => new Set(xs.map((x) => x.key)).size;
const plural = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

/**
 * Drinking isn't something to level up: drinks, wines, beers and bars never add to badges earned by
 * completing things (Explorer, Renaissance). They still count as saved items for Collector.
 */
export const NOT_FOR_COMPLETION_BADGES = new Set(['drinks', 'wines', 'beers', 'bars_nightlife']);

/**
 * Countries from a detail field, once per real thing: a restaurant saved in My Restaurants and in a
 * Restaurants list is one place - its cuisine counts once, and it's "missing" only if no copy has one.
 * `sources` limits which records can carry the field (My Restaurants only has Cuisine where its details
 * table exists). Shared by Achievements and My Passport (CP13).
 */
export function countryStats(xs: Experience[], field: string, read: (v: unknown) => string | null, sources: Set<Experience['source']>) {
  const byKey = new Map<string, unknown[]>();
  for (const x of xs) {
    if (!sources.has(x.source)) continue;
    const list = byKey.get(x.key) ?? [];
    const raw = x.values[field];
    if (raw != null && raw !== '') list.push(raw);
    byKey.set(x.key, list);
  }
  const found = new Set<string>();
  let missing = 0;
  let unclear = 0;
  let regional = 0;
  for (const raws of byKey.values()) {
    if (raws.length === 0) { missing += 1; continue; }
    const c = raws.map(read).find((v): v is string => !!v);
    if (c) found.add(c);
    else if (raws.some(isMultiCountryRegion)) regional += 1; // "Middle East": chosen on purpose, never a country
    else unclear += 1;
  }
  return { found: [...found].sort(), missing, unclear, regional };
}

/** Completions that count for Explorer, Renaissance and My Passport's totals (not drinks, wines, beers, bars). */
export const qualifiesForCompletion = (x: Pick<Experience, 'completed' | 'preset'>) => x.completed && (!x.preset || !NOT_FOR_COMPLETION_BADGES.has(x.preset));

export function computeAchievements(data: AchievementData) {
  const all = experiencesOf(data);
  const done = all.filter((x) => x.completed);
  const inPreset = (p: string) => done.filter((x) => x.preset === p);
  const doneCounted = done.filter(qualifiesForCompletion);

  const byPreset = new Map<string, Set<string>>();
  for (const x of doneCounted) if (x.preset) byPreset.set(x.preset, (byPreset.get(x.preset) ?? new Set()).add(x.key));

  const LIST_ONLY = new Set<Experience['source']>(['list']);
  const cuisineSources = new Set<Experience['source']>(data.restaurantValues ? ['list', 'restaurants'] : ['list']);

  const metric: Record<MetricId, { count: number; note?: string; found?: string[]; needsDetails?: boolean }> = {
    completed: { count: distinct(doneCounted) },
    saved: { count: distinct(all) },
    presetsWithFive: { count: [...byPreset.values()].filter((s) => s.size >= 5).length },
    restaurantsTried: { count: distinct(inPreset('restaurants')) },
    cafesVisited: { count: distinct(inPreset('coffee_shops')) },
    moviesWatched: { count: distinct(inPreset('movies')) },
    showsFinished: { count: distinct(inPreset('shows')) },
    booksRead: { count: distinct(inPreset('books')) },
    activitiesDone: { count: distinct(inPreset('things_to_do')) },
    cuisineCountries: (() => {
      const r = countryStats(inPreset('restaurants'), 'c_cuisine', cuisineCountry, cuisineSources);
      // Only where My Restaurants can't hold a Cuisine yet (its details table isn't on this backend).
      const fromMyRestaurants = data.restaurantValues ? 0 : inPreset('restaurants').filter((x) => x.source === 'restaurants').length;
      const notes = [
        r.missing ? `${plural(r.missing, 'restaurant', 'restaurants')} you’ve been to ${r.missing === 1 ? 'has' : 'have'} no Cuisine yet - add one to count it.` : '',
        r.unclear ? `${plural(r.unclear, 'cuisine', 'cuisines')} couldn’t be matched to one country (e.g. “Asian”, “Fusion”). Use a country’s cuisine, like “Thai”.` : '',
        r.regional ? `${plural(r.regional, 'cuisine is', 'cuisines are')} from a multi-country region (like the Middle East), so ${r.regional === 1 ? 'it doesn’t' : 'they don’t'} count as one country.` : '',
        fromMyRestaurants ? 'Places in My Restaurants have no Cuisine field; save them in a Restaurants list to count their cuisine.' : '',
      ].filter(Boolean);
      return { count: r.found.length, found: r.found, note: notes.join(' ') || undefined, needsDetails: true };
    })(),
    countriesVisited: (() => {
      const r = countryStats(inPreset('travel'), 'c_country', travelCountry, LIST_ONLY);
      const notes = [
        r.missing ? `${plural(r.missing, 'visited place has', 'visited places have')} no Country yet - add one to count it.` : '',
        r.unclear ? `${plural(r.unclear, 'country', 'countries')} weren’t recognised. Write the country’s name, like “Japan”.` : '',
        r.regional ? `${plural(r.regional, 'place is', 'places are')} filed under a multi-country region, which doesn’t count as visiting each country.` : '',
      ].filter(Boolean);
      return { count: r.found.length, found: r.found, note: notes.join(' ') || undefined, needsDetails: true };
    })(),
    coffeeOrigins: (() => {
      const r = countryStats(inPreset('coffee_beans'), 'c_origin', coffeeOrigin, LIST_ONLY);
      const notes = [
        r.missing ? `${plural(r.missing, 'coffee you’ve tried has', 'coffees you’ve tried have')} no Origin yet - add where it was grown.` : '',
        r.unclear ? `${plural(r.unclear, 'origin', 'origins')} couldn’t be matched to one country (blends don’t count).` : '',
        r.regional ? `${plural(r.regional, 'origin is', 'origins are')} a multi-country region, which doesn’t count as one country.` : '',
      ].filter(Boolean);
      return { count: r.found.length, found: r.found, note: notes.join(' ') || undefined, needsDetails: true };
    })(),
  };

  const badges: BadgeProgress[] = BADGES.map((badge) => {
    const m = metric[badge.metric];
    const available = !(m.needsDetails && data.values === null);
    const count = available ? m.count : 0;
    return {
      badge,
      count,
      tier: available ? tierFor(count, badge.thresholds) : 0,
      next: available ? nextThreshold(count, badge.thresholds) : badge.thresholds[0],
      progress: available ? progressToNext(count, badge.thresholds) : 0,
      available,
      note: available ? m.note : `${badge.detail?.label ?? 'Item details'} isn’t available on this version yet, so this badge can’t be tracked.`,
      found: available ? m.found : undefined,
    };
  });

  return {
    badges,
    unlockedFamilies: badges.filter((b) => b.tier > 0).length,
    tiersEarned: badges.reduce((s, b) => s + b.tier, 0),
    totalTiers: badges.length * 4,
  };
}

export type AchievementResult = ReturnType<typeof computeAchievements>;
