// Explore's filters (CP3, map-first Explore): one chip per list preset, plus All Places.
//
// The preset catalog in lib/listPresets.ts is the only source: labels, icons and item nouns come from
// there, and a test checks that every preset has exactly one chip. What this file adds is how Explore
// shows each one - on the map (places you go to) or as a list (things you watch, read, drink or attend) -
// and, for the map ones, which Apple Maps point-of-interest categories genuinely match.
import { MORE_PRESETS, V2_PRESETS, type ListPresetDef } from '@/lib/listPresets';

export type ExploreView = 'map' | 'list';
export type ExploreFilterId = 'all' | string;

export interface ExploreFilter {
  id: ExploreFilterId;
  label: string;
  icon: string;
  view: ExploreView;
  /** The list preset behind the chip (null for All Places). */
  preset: ListPresetDef | null;
  /**
   * Apple Maps POI categories (MapKit JS PointOfInterestCategory names) a result must have to show
   * under this chip. Map chips only. A result in any other category is dropped, so Restaurants never
   * shows shops and Coffee Shops never shows restaurants.
   */
  poiCategories: string[];
}

/** Attractions and destinations, not where to eat: what Travel shows on the map. */
const TRAVEL_POIS = [
  'Landmark', 'Museum', 'NationalPark', 'NationalMonument', 'Park', 'Beach', 'Castle', 'Fortress',
  'Aquarium', 'Zoo', 'AmusementPark', 'Planetarium',
];

/**
 * Bars & Nightlife (CP5): venues where people go out to drink. Apple's documented categories for that are
 * Nightlife (bars, clubs, lounges) plus the brewery, winery and distillery taprooms.
 */
const NIGHTLIFE_POIS = ['Nightlife', 'Brewery', 'Winery', 'Distillery'];

/**
 * Things to Do (CP5): single activities and attractions. It includes every Travel sight (a museum is both),
 * plus entertainment and activity venues. Which list a shared category goes to is settled in
 * preferredPresetFor(), never by guessing.
 */
const THINGS_TO_DO_POIS = [
  ...TRAVEL_POIS,
  'Theater', 'MovieTheater', 'MusicVenue', 'Stadium', 'Fairground',
  'Bowling', 'MiniGolf', 'GoKart', 'Golf', 'Hiking', 'Kayaking', 'RockClimbing', 'Skating', 'SkatePark', 'Skiing', 'Surfing', 'Swimming',
];

/** The presets Explore shows on a map, and what matches each. Every other preset is a list. */
const MAP_POIS: Record<string, string[]> = {
  restaurants: ['Restaurant'],
  coffee_shops: ['Cafe'],
  bars_nightlife: NIGHTLIFE_POIS,
  things_to_do: THINGS_TO_DO_POIS,
  stores: ['Store'],
  travel: TRAVEL_POIS,
};

/** Chip order: All Places, the map presets, then the list presets (as in the CP3 brief). */
const ORDER = [
  'restaurants', 'coffee_shops', 'bars_nightlife', 'things_to_do', 'stores', 'travel',
  'movies', 'shows', 'books', 'coffee_beans', 'wines', 'beers', 'drinks', 'concerts',
];

const PRESETS = [...V2_PRESETS, ...MORE_PRESETS];
const rank = (key: string) => {
  const i = ORDER.indexOf(key);
  return i === -1 ? ORDER.length : i;
};

export const ALL_PLACES: ExploreFilter = {
  id: 'all',
  label: 'All Places',
  icon: '✨',
  view: 'map',
  preset: null,
  poiCategories: Array.from(new Set(Object.values(MAP_POIS).flat())),
};

export const EXPLORE_FILTERS: ExploreFilter[] = [
  ALL_PLACES,
  ...[...PRESETS]
    .sort((a, b) => rank(a.key) - rank(b.key))
    .map((p): ExploreFilter => ({
      id: p.key,
      label: p.label,
      icon: p.icon,
      view: MAP_POIS[p.key] ? 'map' : 'list',
      preset: p,
      poiCategories: MAP_POIS[p.key] ?? [],
    })),
];

export function filterById(id: string | null | undefined): ExploreFilter | null {
  return EXPLORE_FILTERS.find((f) => f.id === id) ?? null;
}

/** Does an Apple result belong under this chip? Results with no category never do. */
export function matchesFilter(filter: ExploreFilter, poiCategory: string | null | undefined): boolean {
  return !!poiCategory && filter.poiCategories.includes(poiCategory);
}

/**
 * When an Apple category fits more than one map preset, which one a save goes to without a chip to say
 * so (All Places). The only overlap is Travel and Things to Do: an individual sight or activity is a
 * thing to do; Travel is for destinations and trips, and is chosen by being on the Travel chip (or by
 * the person). Any other overlap returns null, so the person is asked rather than guessed for.
 */
export function preferredPresetFor(poiCategory: string | null | undefined): string | null {
  const fits = EXPLORE_FILTERS.filter((f) => f.id !== 'all' && f.view === 'map' && matchesFilter(f, poiCategory)).map((f) => f.id);
  if (fits.length === 1) return fits[0];
  if (fits.length === 2 && fits.includes('things_to_do') && fits.includes('travel')) return 'things_to_do';
  return null;
}

/**
 * Explore's URL: /explore?f=<preset key>. Links from before CP3 used ?c= with the old place
 * categories; they open the closest chip (Bars & Drinks has no preset until CP5, so it opens All).
 */
// "drinks" was the Bars & Drinks place category before CP3: it opens Bars & Nightlife (CP5), never the Drinks list preset.
const LEGACY: Record<string, ExploreFilterId> = { all: 'all', food: 'restaurants', coffee: 'coffee_shops', drinks: 'bars_nightlife', bars: 'bars_nightlife', events: 'all' };

export function filterFromSearch(search: string): ExploreFilterId | null {
  const params = new URLSearchParams(search);
  const f = params.get('f');
  if (f && filterById(f)) return f;
  const c = params.get('c');
  if (c && c in LEGACY) return LEGACY[c];
  return null;
}

export function explorePath(id: ExploreFilterId): string {
  return id === 'all' ? '/explore' : `/explore?f=${id}`;
}
