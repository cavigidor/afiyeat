// Explore's map search (CP3): points of interest in a map area, place-or-area search, and the name of
// the area on screen - all through MapKit JS services, the same Apple Maps integration that draws the
// map. Nothing here is stored: results live in memory (React Query) for the session only, in line with
// Apple's terms (only a place's ID may be kept, which saving to a list already does).
import { loadMapKit, type MapKit } from '@/lib/appleMaps';

export interface MapRegion {
  lat: number;
  lng: number;
  latDelta: number;
  lngDelta: number;
}

/** One Apple Maps result on Explore's map. */
export interface MapPlace {
  /** Apple Place ID when MapKit gives one (kept when saved), else a stable stand-in. */
  id: string;
  appleId: string | null;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  /** MapKit PointOfInterestCategory name, e.g. "Cafe". */
  category: string | null;
}

export type MapSearchResult =
  | { kind: 'places'; places: MapPlace[] }
  | { kind: 'area'; region: MapRegion; label: string }
  | { kind: 'none' };

/** A search area, rounded so nearby identical areas share one cached request. */
export function regionKey(r: MapRegion): string {
  const f = (n: number) => n.toFixed(3);
  return `${f(r.lat)},${f(r.lng)},${f(r.latDelta)},${f(r.lngDelta)}`;
}

/** True when the visible map has moved far enough from the searched area that a new search is worth it. */
export function movedEnough(searched: MapRegion, now: MapRegion): boolean {
  const dLat = Math.abs(searched.lat - now.lat) / Math.max(searched.latDelta, 1e-6);
  const dLng = Math.abs(searched.lng - now.lng) / Math.max(searched.lngDelta, 1e-6);
  const zoom = Math.abs(Math.log2(Math.max(now.latDelta, 1e-6) / Math.max(searched.latDelta, 1e-6)));
  return dLat > 0.25 || dLng > 0.25 || zoom > 0.6;
}

export function inRegion(r: MapRegion, lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (lat == null || lng == null) return false;
  return Math.abs(lat - r.lat) <= r.latDelta / 2 && Math.abs(lng - r.lng) <= r.lngDelta / 2;
}

function mkRegion(mk: MapKit, r: MapRegion) {
  return new mk.CoordinateRegion(new mk.Coordinate(r.lat, r.lng), new mk.CoordinateSpan(r.latDelta, r.lngDelta));
}

function poiFilter(mk: MapKit, categories: string[]) {
  const known = categories.map((c) => mk.PointOfInterestCategory?.[c]).filter(Boolean);
  return known.length && mk.PointOfInterestFilter ? mk.PointOfInterestFilter.including(known) : undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toMapPlace(p: any): MapPlace | null {
  const lat = p?.coordinate?.latitude;
  const lng = p?.coordinate?.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !p?.name) return null;
  const appleId = typeof p.id === 'string' && p.id ? p.id : null;
  return {
    id: appleId ?? `${lat.toFixed(5)},${lng.toFixed(5)}:${p.name}`,
    appleId,
    name: String(p.name),
    address: typeof p.formattedAddress === 'string' ? p.formattedAddress : null,
    latitude: lat,
    longitude: lng,
    category: typeof p.pointOfInterestCategory === 'string' ? p.pointOfInterestCategory : null,
  };
}

/** Wraps MapKit's callback style; MapKit reports "no results" as an error, which is not a failure here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function run<T>(start: (done: (error: any, data: any) => void) => void, empty: T, pick: (data: any) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    start((error, data) => {
      if (error) {
        const msg = String(error?.message ?? error ?? '');
        if (/no.?results|not.?found|zero/i.test(msg)) resolve(empty);
        else reject(new Error("Couldn't search the map right now."));
        return;
      }
      resolve(pick(data));
    });
  });
}

const dedupe = (places: MapPlace[]) => {
  const seen = new Set<string>();
  return places.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
};

/** Points of interest in an area, in the given categories only. One Apple request. */
export async function searchPoisInRegion(categories: string[], region: MapRegion): Promise<MapPlace[]> {
  const mk = await loadMapKit();
  const search = new mk.PointsOfInterestSearch({ region: mkRegion(mk, region), pointOfInterestFilter: poiFilter(mk, categories), language: 'en' });
  const places = await run<MapPlace[]>((done) => search.search(done), [], (data) =>
    (data?.places ?? []).map(toMapPlace).filter((p: MapPlace | null): p is MapPlace => !!p));
  // Apple's filter is the first check; this is the second, so a stray category can never slip in.
  return dedupe(places.filter((p) => !!p.category && categories.includes(p.category)));
}

/**
 * The search bar on the map: a place ("blue bottle"), or an area ("Lisbon", "Wicker Park"). Places in the
 * chip's categories win; otherwise the first address result is treated as an area to move the map to.
 */
export async function searchMap(query: string, categories: string[], near: MapRegion): Promise<MapSearchResult> {
  const q = query.trim();
  if (q.length < 2) return { kind: 'none' };
  const mk = await loadMapKit();
  const search = new mk.Search({
    region: mkRegion(mk, near),
    includeAddresses: true,
    includePointsOfInterest: true,
    includeQueries: false,
    // Apple-documented SearchConstructorOptions; the results are still checked again below.
    pointOfInterestFilter: poiFilter(mk, categories),
    language: 'en',
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = await run<any[]>((done) => search.search(q, done), [], (data) => data?.places ?? []);
  const first = raw[0];
  // An address-type first result ("Paris", "Wicker Park, Chicago") is an area to look at.
  if (first && !first.pointOfInterestCategory && first.coordinate) {
    const r = first.region;
    const region: MapRegion = r?.center && r?.span
      ? { lat: r.center.latitude, lng: r.center.longitude, latDelta: Math.min(Math.max(r.span.latitudeDelta, 0.02), 2), lngDelta: Math.min(Math.max(r.span.longitudeDelta, 0.02), 2) }
      : { lat: first.coordinate.latitude, lng: first.coordinate.longitude, latDelta: 0.08, lngDelta: 0.08 };
    return { kind: 'area', region, label: String(first.locality || first.name || q) };
  }
  const places = dedupe(raw.map(toMapPlace).filter((p): p is MapPlace => !!p && !!p.category && categories.includes(p.category)));
  return places.length ? { kind: 'places', places } : { kind: 'none' };
}

/** "Chicago", "Lisbon" - the name for the area being shown. Null when Apple has none. */
export async function areaName(region: MapRegion): Promise<string | null> {
  const mk = await loadMapKit();
  if (!mk.Geocoder) return null;
  const geocoder = new mk.Geocoder({ language: 'en' });
  try {
    return await run<string | null>((done) => geocoder.reverseLookup(new mk.Coordinate(region.lat, region.lng), done), null, (data) => {
      const r = data?.results?.[0];
      return r?.locality || r?.subLocality || r?.administrativeArea || r?.country || null;
    });
  } catch {
    return null;
  }
}

/**
 * One Apple place by its Place ID (CP25: a point of interest tapped on the map), for its address and
 * category. Shown while the place is open and kept in memory only; saving still stores just the ID.
 * Null when Apple has nothing for the ID or the lookup isn't available.
 */
export async function lookupApplePlace(id: string): Promise<MapPlace | null> {
  const mk = await loadMapKit();
  if (!mk.PlaceLookup) return null;
  try {
    const place = await new mk.PlaceLookup({ language: 'en' }).getPlace(id);
    return toMapPlace(place);
  } catch {
    return null;
  }
}

/**
 * CP25 correction: the place behind a point of interest the person tapped, from Apple's documented
 * PlaceLookup.getPlace(MapFeatureAnnotation) (MapKit JS 5.78.1+). Its `appleId` is the authoritative Place
 * ID - the only thing that may be stored. Kept in memory only. Null when Apple can't identify it, the
 * lookup fails or this MapKit has no PlaceLookup.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function resolveMapFeature(annotation: any): Promise<MapPlace | null> {
  if (!annotation) return null;
  const mk = await loadMapKit();
  if (!mk.PlaceLookup) return null;
  try {
    const place = await new mk.PlaceLookup({ language: 'en' }).getPlace(annotation);
    const p = toMapPlace(place);
    return p?.appleId ? p : null;
  } catch {
    return null;
  }
}

/** A point of interest the person tapped on the map itself (an Apple map feature, not one of our pins). */
export interface MapFeature {
  /** Apple Place ID from PlaceLookup.getPlace(annotation) once it answers (null until then). Only this may be stored. */
  appleId: string | null;
  name: string;
  latitude: number;
  longitude: number;
  /** MapKit PointOfInterestCategory name, e.g. "Cafe". */
  category: string | null;
}
