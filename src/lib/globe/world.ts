// My World (CP22): which countries the globe highlights, and what's behind each one. Worked out from the
// same records and the same rules as My Passport and the country badges (achievements/compute.ts):
// the same identity rule (one thing saved twice is one thing), the same completion rule, and the same
// country readers (normalize.ts). Nothing is inferred from names, addresses, roasters or the person's
// location, and nothing here is stored.
import {
  countryStats,
  experiencesOf,
  type AchievementData,
  type Experience,
} from '@/lib/achievements/compute';
import { coffeeOrigin, cuisineCountry, travelCountry } from '@/lib/achievements/normalize';
import { linkFor } from '@/lib/surprise';
import { APP_COUNTRY_A3 } from './countryCodes';

export type WorldCategoryId = 'travel' | 'cuisines' | 'coffee';

interface CategoryDef {
  id: WorldCategoryId;
  label: string;
  preset: string;
  field: string;
  fieldLabel: string;
  read: (v: unknown) => string | null;
  /** "12 countries visited" */
  total: (n: number) => string;
  /** In a country's details: "4 visited destinations" / "2 destinations saved for later". */
  done: (n: number) => string;
  saved: (n: number) => string;
  empty: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const WORLD_CATEGORIES: readonly CategoryDef[] = [
  {
    id: 'travel', label: 'Travel', preset: 'travel', field: 'c_country', fieldLabel: 'Country', read: travelCountry,
    total: (n) => plural(n, 'country visited', 'countries visited'),
    done: (n) => plural(n, 'visited destination', 'visited destinations'),
    saved: (n) => `${plural(n, 'destination', 'destinations')} saved for later`,
    empty: 'Mark Travel places as Visited and fill in their Country.',
  },
  {
    id: 'cuisines', label: 'Cuisines', preset: 'restaurants', field: 'c_cuisine', fieldLabel: 'Cuisine', read: cuisineCountry,
    total: (n) => plural(n, 'cuisine explored', 'cuisines explored'),
    done: (n) => plural(n, 'restaurant tried', 'restaurants tried'),
    saved: (n) => `${plural(n, 'restaurant', 'restaurants')} saved`,
    empty: 'Fill in Cuisine on restaurants you’ve been to.',
  },
  {
    id: 'coffee', label: 'Coffee origins', preset: 'coffee_beans', field: 'c_origin', fieldLabel: 'Origin', read: coffeeOrigin,
    total: (n) => plural(n, 'coffee origin explored', 'coffee origins explored'),
    done: (n) => plural(n, 'coffee tried', 'coffees tried'),
    saved: (n) => `${plural(n, 'coffee', 'coffees')} saved`,
    empty: 'Fill in Origin on coffees you’ve tried.',
  },
];

export const categoryDef = (id: WorldCategoryId) => WORLD_CATEGORIES.find((c) => c.id === id)!;

/** One distinct thing, for a country's details. */
export interface WorldEntry {
  key: string;
  name: string;
  status: string | null;
  /** Where it opens (its list, on that item). */
  path: string;
  /** How many saved copies it has (one thing saved in two lists is still one entry). */
  copies: number;
}

export interface WorldCountry {
  /** The app's name for the country ("Türkiye"). */
  name: string;
  /** Natural Earth ADM0_A3 of its globe feature. */
  a3: string;
  completed: WorldEntry[];
  /** Saved but not completed (and not completed in another copy either). Never highlighted. */
  saved: WorldEntry[];
}

export interface WorldCategory {
  id: WorldCategoryId;
  /** False when item details don't exist on this backend: shown as unavailable, never as 0. */
  available: boolean;
  /** Countries with at least one completed thing: exactly My Passport's list for this category. */
  completedCountries: string[];
  /** Every country with something completed or saved, by name. */
  countries: Map<string, WorldCountry>;
  /** Completed things without the field filled in / whose value didn't name one country (as My Passport). */
  missing: number;
  unclear: number;
  /** My Restaurants places that can't hold a Cuisine on this backend. */
  unsupported: number;
}

export type WorldData = Record<WorldCategoryId, WorldCategory>;

const LIST_ONLY = new Set<Experience['source']>(['list']);

function entriesByCountry(xs: Experience[], field: string, read: (v: unknown) => string | null, sources: Set<Experience['source']>, copiesOf: (key: string) => number) {
  // Group copies of one thing, then read its country the way countryStats does: the first copy that
  // names one country decides.
  const byKey = new Map<string, Experience[]>();
  for (const x of xs) {
    if (!sources.has(x.source)) continue;
    byKey.set(x.key, [...(byKey.get(x.key) ?? []), x]);
  }
  const out = new Map<string, WorldEntry[]>();
  for (const [key, copies] of byKey) {
    const country = copies.map((c) => c.values[field]).filter((v) => v != null && v !== '').map(read).find((v): v is string => !!v);
    if (!country) continue;
    const first = copies[0];
    const entry: WorldEntry = { key, name: first.ref.name, status: first.ref.status, path: linkFor(first), copies: copiesOf(key) };
    out.set(country, [...(out.get(country) ?? []), entry]);
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Everything the globe shows, for all three categories, from the person's own records. */
export function computeWorld(data: AchievementData): WorldData {
  const all = experiencesOf(data);
  const detailsAvailable = data.values !== null;

  const build = (def: CategoryDef): WorldCategory => {
    const inPreset = all.filter((x) => x.preset === def.preset);
    const done = inPreset.filter((x) => x.completed);
    // Saved only: not done in this copy, nor in another copy of the same thing in this category (the way
    // My Passport counts a category's completions). It is never highlighted.
    const doneKeys = new Set(done.map((x) => x.key));
    const savedOnly = inPreset.filter((x) => !x.completed && !doneKeys.has(x.key));
    const sources = def.id === 'cuisines'
      ? new Set<Experience['source']>(data.restaurantValues ? ['list', 'restaurants'] : ['list'])
      : LIST_ONLY;
    const unsupported = def.id === 'cuisines' && !data.restaurantValues ? done.filter((x) => x.source === 'restaurants').length : 0;
    if (!detailsAvailable) {
      return { id: def.id, available: false, completedCountries: [], countries: new Map(), missing: 0, unclear: 0, unsupported: 0 };
    }
    const stats = countryStats(done, def.field, def.read, sources);
    const copies = new Map<string, number>();
    for (const x of inPreset) copies.set(x.key, (copies.get(x.key) ?? 0) + 1);
    const copiesOf = (key: string) => copies.get(key) ?? 1;
    const doneBy = entriesByCountry(done, def.field, def.read, sources, copiesOf);
    const savedBy = entriesByCountry(savedOnly, def.field, def.read, sources, copiesOf);
    const countries = new Map<string, WorldCountry>();
    for (const name of new Set([...doneBy.keys(), ...savedBy.keys()])) {
      const a3 = APP_COUNTRY_A3[name];
      if (!a3) continue; // every recognised country has one (tested); never guess
      countries.set(name, { name, a3, completed: doneBy.get(name) ?? [], saved: savedBy.get(name) ?? [] });
    }
    return { id: def.id, available: true, completedCountries: stats.found, countries, missing: stats.missing, unclear: stats.unclear, unsupported };
  };

  return { travel: build(WORLD_CATEGORIES[0]), cuisines: build(WORLD_CATEGORIES[1]), coffee: build(WORLD_CATEGORIES[2]) };
}

/** The Natural Earth features to highlight for a category: completed countries only. */
export function highlightedA3(cat: WorldCategory): string[] {
  return cat.completedCountries.map((n) => APP_COUNTRY_A3[n]).filter(Boolean);
}
