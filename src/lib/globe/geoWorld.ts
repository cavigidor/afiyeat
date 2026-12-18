// CP26: My World by place, not just by country. Each category keeps its own geography - where you went
// (Travel), where the food comes from (Cuisines), where the coffee grew (Coffee origins) and where the wine
// was made (Wines) - for all its lists together or for one list. A Tuscan wine highlights Tuscany under
// Wines only; a Middle Eastern restaurant highlights the Middle East under Cuisines and says nothing about
// where you've been. Same records, identity rule and completion rule as My Passport; nothing is stored,
// and badges, totals and alcohol exclusions are untouched (they still read achievements/normalize.ts).
import { countryStats, experiencesOf, type AchievementData, type Experience } from '@/lib/achievements/compute';
import { coffeeOrigin, cuisineCountry, travelCountry } from '@/lib/achievements/normalize';
import { presetForIcon } from '@/lib/listPresets';
import { linkFor } from '@/lib/surprise';
import { resolvePlace, type GeoField } from '@/lib/geo/classify';
import type { GeoCatalog, GeoPlace } from '@/lib/geo/catalog';
import type { WorldEntry } from './world';

export type GeoCategoryId = 'travel' | 'cuisines' | 'coffee' | 'wines';

export interface GeoCategoryDef {
  id: GeoCategoryId;
  label: string;
  preset: string;
  field: string;
  geoField: GeoField;
  fieldLabel: string;
  /** "3 regions explored" */
  total: (n: number) => string;
  done: (n: number) => string;
  saved: (n: number) => string;
  empty: string;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const GEO_CATEGORIES: readonly GeoCategoryDef[] = [
  {
    id: 'travel', label: 'Travel', preset: 'travel', field: 'c_country', geoField: 'travel', fieldLabel: 'Country',
    total: (n) => plural(n, 'country visited', 'countries visited'),
    done: (n) => plural(n, 'visited destination', 'visited destinations'),
    saved: (n) => `${plural(n, 'destination', 'destinations')} saved for later`,
    empty: 'Mark Travel places as Visited and choose their country or region.',
  },
  {
    id: 'cuisines', label: 'Cuisines', preset: 'restaurants', field: 'c_cuisine', geoField: 'cuisine', fieldLabel: 'Cuisine',
    total: (n) => plural(n, 'cuisine explored', 'cuisines explored'),
    done: (n) => plural(n, 'restaurant tried', 'restaurants tried'),
    saved: (n) => `${plural(n, 'restaurant', 'restaurants')} saved`,
    empty: 'Choose a Cuisine on restaurants you’ve been to.',
  },
  {
    id: 'coffee', label: 'Coffee', preset: 'coffee_beans', field: 'c_origin', geoField: 'coffee', fieldLabel: 'Origin',
    total: (n) => plural(n, 'coffee origin explored', 'coffee origins explored'),
    done: (n) => plural(n, 'coffee tried', 'coffees tried'),
    saved: (n) => `${plural(n, 'coffee', 'coffees')} saved`,
    empty: 'Choose the Origin of coffees you’ve tried.',
  },
  {
    id: 'wines', label: 'Wines', preset: 'wines', field: 'c_region', geoField: 'wine', fieldLabel: 'Region',
    total: (n) => plural(n, 'wine region explored', 'wine regions explored'),
    done: (n) => plural(n, 'wine tried', 'wines tried'),
    saved: (n) => `${plural(n, 'wine', 'wines')} saved`,
    empty: 'Choose the Region of wines you’ve tried.',
  },
];

export const geoCategoryDef = (id: GeoCategoryId) => GEO_CATEGORIES.find((c) => c.id === id)!;

/** One place in one view, and the distinct things behind it. */
export interface GeoWorldPlace {
  place: GeoPlace;
  completed: WorldEntry[];
  /** Saved but not completed (and not completed in another copy). Never highlighted. */
  saved: WorldEntry[];
}

export interface GeoWorldView {
  places: Map<string, GeoWorldPlace>;
  /** Places with at least one completed thing: these are highlighted. */
  completed: GeoPlace[];
  /** The headline number: countries visited (Travel), or distinct places explored (the others). */
  count: number;
  /** Travel only: regions and areas visited below country level. */
  regions: number;
  /** CP26.1: the countries behind the completed things, by the same rule and records as My Passport and
   *  the badges (Travel: countries visited; Cuisines: Around the World; Coffee: Bean Explorer). A multi-country
   *  region or a territory is never a country. */
  countryNames: string[];
  /** Completed things filed under a multi-country region (Middle East): shown, never counted as a country. */
  regional: number;
  /** Completed things with the field empty / with a value that doesn't name a place. */
  missing: number;
  unclear: number;
  /** Highlight: whole countries (ADM0_A3) and subdivision ids, each once however many places share it. */
  countries: string[];
  admin: number[];
  /** Of `admin`, the subdivisions that only approximate a place's area (Gironde for Bordeaux): drawn hatched.
   *  A subdivision that is also exactly a completed place (Gironde itself) is not in here. */
  approxAdmin: number[];
  /** Completed places whose shading is an approximation (said in the view and drawn hatched). */
  approximate: GeoPlace[];
  /** Completed places with no boundary to shade (said in the view, never shaded as something else). */
  unshaded: GeoPlace[];
}

export interface GeoWorldCategory {
  id: GeoCategoryId;
  available: boolean;
  all: GeoWorldView;
  /** One view per list of this kind (My Restaurants counts as a list for Cuisines). */
  lists: { id: string; name: string; view: GeoWorldView }[];
  unsupported: number;
}

export type GeoWorldData = Record<GeoCategoryId, GeoWorldCategory>;

/** The one country reader per category, shared with My Passport and Achievements (achievements/normalize). */
export const COUNTRY_READER: Record<GeoCategoryId, (v: unknown) => string | null> = {
  travel: travelCountry, cuisines: cuisineCountry, coffee: coffeeOrigin, wines: travelCountry,
};
const ANY_SOURCE = new Set<Experience['source']>(['list', 'restaurants']);

const MY_RESTAURANTS = 'my-restaurants';

function buildView(cat: GeoCatalog, def: GeoCategoryDef, inPreset: Experience[], copiesOf: (key: string) => number): GeoWorldView {
  const done = inPreset.filter((x) => x.completed);
  const doneKeys = new Set(done.map((x) => x.key));
  const savedOnly = inPreset.filter((x) => !x.completed && !doneKeys.has(x.key));

  // One identity, one place: the first copy whose value names a place decides (as My Passport does).
  const group = (xs: Experience[]) => {
    const byKey = new Map<string, Experience[]>();
    for (const x of xs) byKey.set(x.key, [...(byKey.get(x.key) ?? []), x]);
    const out = new Map<string, { place: GeoPlace; entry: WorldEntry }[]>();
    let missing = 0;
    let unclear = 0;
    for (const [key, copies] of byKey) {
      let place: GeoPlace | null = null;
      let first: Experience | null = null;
      for (const c of copies) {
        const p = resolvePlace(cat, c.values[def.field], def.geoField);
        if (p) { place = p; first = c; break; }
      }
      if (!place || !first) {
        const anyValue = copies.some((c) => typeof c.values[def.field] === 'string' && (c.values[def.field] as string).trim());
        if (anyValue) unclear += 1; else missing += 1;
        continue;
      }
      const entry: WorldEntry = { key, name: first.ref.name, status: first.ref.status, path: linkFor(first), copies: copiesOf(key) };
      out.set(place.id, [...(out.get(place.id) ?? []), { place, entry }]);
    }
    return { out, missing, unclear };
  };

  const d = group(done);
  const s = group(savedOnly);
  const places = new Map<string, GeoWorldPlace>();
  for (const id of new Set([...d.out.keys(), ...s.out.keys()])) {
    const place = (d.out.get(id) ?? s.out.get(id))![0].place;
    const sort = (xs: WorldEntry[]) => xs.sort((a, b) => a.name.localeCompare(b.name));
    places.set(id, { place, completed: sort((d.out.get(id) ?? []).map((x) => x.entry)), saved: sort((s.out.get(id) ?? []).map((x) => x.entry)) });
  }
  const completed = [...places.values()].filter((p) => p.completed.length).map((p) => p.place);
  const countries = new Set<string>();
  const admin = new Set<number>();
  const exactAdmin = new Set<number>();
  const approxAdmin = new Set<number>();
  for (const p of completed) {
    for (const a3 of p.countries) countries.add(a3);
    for (const id of p.admin) admin.add(id);
    for (const id of p.admin) (isApproximate(p) ? approxAdmin : exactAdmin).add(id);
  }
  for (const id of exactAdmin) approxAdmin.delete(id);
  // Countries: exactly My Passport's rule on exactly its records (the caller passes the same sources).
  const byCountry = countryStats(done, def.field, COUNTRY_READER[def.id], ANY_SOURCE);
  let count = completed.length;
  let regions = 0;
  if (def.id === 'travel') {
    // Where you physically went: a region counts its country; a multi-country region counts none.
    regions = completed.filter((p) => p.kind !== 'country' && p.kind !== 'group').length;
    count = byCountry.found.length;
  }
  return {
    places, completed, count, regions, missing: d.missing, unclear: d.unclear,
    countryNames: byCountry.found, regional: byCountry.regional,
    countries: [...countries], admin: [...admin], approxAdmin: [...approxAdmin],
    approximate: completed.filter(isApproximate), unshaded: completed.filter((p) => p.noBoundary),
  };
}

/** A wine or coffee region shaded through the subdivisions that contain it (Bordeaux as Gironde). */
export function isApproximate(p: GeoPlace): boolean {
  return (p.kind === 'wine' || p.kind === 'coffee') && !p.noBoundary && p.admin.length > 0 && !!p.note;
}

/** Everything My World shows by place, for all four categories and each of their lists. */
export function computeGeoWorld(data: AchievementData, cat: GeoCatalog): GeoWorldData {
  const all = experiencesOf(data);
  const detailsAvailable = data.values !== null;
  const listName = new Map(data.lists.map((l) => [l.id, l.name ?? 'List']));
  const listPreset = new Map(data.lists.map((l) => [l.id, presetForIcon(l.icon)?.key ?? null]));

  const build = (def: GeoCategoryDef): GeoWorldCategory => {
    const restaurantsOk = def.id === 'cuisines' && !!data.restaurantValues;
    const inPreset = all.filter((x) => x.preset === def.preset && (x.source === 'list' || restaurantsOk));
    const unsupported = def.id === 'cuisines' && !data.restaurantValues
      ? all.filter((x) => x.preset === 'restaurants' && x.source === 'restaurants' && x.completed).length : 0;
    const copies = new Map<string, number>();
    for (const x of inPreset) copies.set(x.key, (copies.get(x.key) ?? 0) + 1);
    const copiesOf = (key: string) => copies.get(key) ?? 1;
    const empty = buildView(cat, def, [], copiesOf);
    if (!detailsAvailable) return { id: def.id, available: false, all: empty, lists: [], unsupported: 0 };
    const listIds = [...new Set(inPreset.map((x) => (x.source === 'restaurants' ? MY_RESTAURANTS : x.ref.listId ?? '')))]
      .filter((id) => id === MY_RESTAURANTS || listPreset.get(id) === def.preset);
    const lists = listIds
      .map((id) => ({
        id,
        name: id === MY_RESTAURANTS ? 'My Restaurants' : listName.get(id) ?? 'List',
        view: buildView(cat, def, inPreset.filter((x) => (x.source === 'restaurants' ? MY_RESTAURANTS : x.ref.listId) === id), copiesOf),
      }))
      .filter((l) => l.view.places.size > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    return { id: def.id, available: true, all: buildView(cat, def, inPreset, copiesOf), lists, unsupported };
  };

  return {
    travel: build(GEO_CATEGORIES[0]),
    cuisines: build(GEO_CATEGORIES[1]),
    coffee: build(GEO_CATEGORIES[2]),
    wines: build(GEO_CATEGORIES[3]),
  };
}

/**
 * The place a tap on the globe refers to in a view: the most specific place shown there that covers the
 * point (Tuscany before Italy before the Mediterranean), or null.
 */
export function placeAt(view: GeoWorldView, a3: string | null, admin: number): GeoWorldPlace | null {
  const hits = [...view.places.values()].filter(({ place }) =>
    (admin > 0 && place.admin.includes(admin)) || (!!a3 && place.countries.includes(a3)));
  if (!hits.length) return null;
  // What's highlighted there first (completed), then the most specific: a region, a country, a multi-country region.
  const rank = (p: GeoPlace) => (p.admin.length ? 0 : p.kind === 'country' ? 1 : 2);
  const done = (w: GeoWorldPlace) => (w.completed.length ? 0 : 1);
  return hits.sort((x, y) => done(x) - done(y) || rank(x.place) - rank(y.place) || x.place.px - y.place.px)[0];
}
