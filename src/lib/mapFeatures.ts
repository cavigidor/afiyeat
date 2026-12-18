// CP25: small rules for Explore's map interactions - turning the map, tapping Apple's own points of
// interest, and whether a tapped place can be saved. Kept apart from the components so they can be tested.
import { ALL_PLACES } from '@/lib/exploreFilters';
import type { MapFeature } from '@/lib/mapSearch';

/** The heading the map is turned to, as 0-359 (0 = north up). */
export function normalizedRotation(deg: unknown): number {
  const n = typeof deg === 'number' && Number.isFinite(deg) ? deg % 360 : 0;
  return n < 0 ? n + 360 : n;
}

/** Turned far enough from north to show the compass (a sliver of a degree is just float noise). */
export const isTurned = (deg: number) => deg > 0.5 && deg < 359.5;

/**
 * A tapped Apple map feature, or null for one of our own pins (they carry data.id) or anything without
 * a usable coordinate and name.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function featureFromAnnotation(annotation: any, poiType?: string): MapFeature | null {
  if (!annotation || annotation.data?.id || annotation.data?.userLocation) return null;
  const lat = annotation.coordinate?.latitude;
  const lng = annotation.coordinate?.longitude;
  const name = typeof annotation.title === 'string' ? annotation.title.trim() : '';
  if (typeof lat !== 'number' || typeof lng !== 'number' || !name) return null;
  // Only points of interest (not, say, a physical feature like a mountain), when MapKit says which.
  if (poiType && annotation.featureType && annotation.featureType !== poiType) return null;
  return {
    appleId: typeof annotation.id === 'string' && annotation.id ? annotation.id : null,
    name,
    latitude: lat,
    longitude: lng,
    category: typeof annotation.pointOfInterestCategory === 'string' && annotation.pointOfInterestCategory ? annotation.pointOfInterestCategory : null,
  };
}

/**
 * CP25: why a tapped Apple point of interest can't go straight into a list, or null when it can. Only an
 * Apple Place ID may be stored for an Apple place, so a feature without one isn't saved from the map; and
 * only the kinds of place Afiyeat's place lists cover are offered.
 */
export function featureSaveNote(f: Pick<MapFeature, 'appleId' | 'category'>): string | null {
  if (!f.appleId) return "Apple Maps doesn't share this place for saving. Search for it by name to add it.";
  if (f.category && !ALL_PLACES.poiCategories.includes(f.category)) return "Afiyeat's place lists don't include this kind of place.";
  return null;
}
