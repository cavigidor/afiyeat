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

/** The presets Explore shows on a map, and what matches each. Every other preset is a list. */
const MAP_POIS: Record<string, string[]> = {
  restaurants: ['Restaurant'],
  coffee_shops: ['Cafe'],
  stores: ['Store'],
  travel: TRAVEL_POIS,
};

/** Chip order: All Places, the map presets, then the list presets (as in the CP3 brief). */
const ORDER = ['restaurants', 'coffee_shops', 'stores', 'travel', 'movies', 'shows', 'books', 'coffee_beans', 'wines', 'beers', 'drinks', 'concerts'];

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
 * Explore's URL: /explore?f=<preset key>. Links from before CP3 used ?c= with the old place
 * categories; they open the closest chip (Bars & Drinks has no preset until CP5, so it opens All).
 */
const LEGACY: Record<string, ExploreFilterId> = { all: 'all', food: 'restaurants', coffee: 'coffee_shops', drinks: 'all', events: 'all' };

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
