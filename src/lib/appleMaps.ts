import { supabase } from '@/integrations/supabase/client';
import { getEdgeFunctionErrorMessage } from '@/lib/edgeFunctionError';

/**
 * Apple Maps for the app: place search, place details and MapKit JS.
 *
 * Everything goes through the apple-maps edge function, which holds the
 * Apple key. Apple lets us keep a place's ID permanently but its details
 * (name, address, coordinates) only temporarily, so details come from
 * resolveApplePlaces() - backed by a short-lived server cache - rather
 * than being stored on saved items.
 */

export interface ApplePlace {
  id: string;
  name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  category: string | null;
  countryCode: string | null;
}

async function invoke<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('apple-maps', { body });
  if (error) throw new Error(await getEdgeFunctionErrorMessage(error, fallback));
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

// ---------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------

export async function searchApplePlaces(
  query: string,
  options: { latitude?: number | null; longitude?: number | null; kind?: 'food' | 'any' } = {},
): Promise<ApplePlace[]> {
  const result = await invoke<{ results: ApplePlace[] }>(
    {
      action: 'search',
      query,
      latitude: options.latitude ?? undefined,
      longitude: options.longitude ?? undefined,
      kind: options.kind ?? 'food',
    },
    "Couldn't search places right now.",
  );
  return Array.isArray(result.results) ? result.results : [];
}

let warmedUp = false;

/**
 * Wakes the search function before the user types, so the first real
 * search doesn't also pay for a cold start. Sends an empty query, which
 * the function answers without calling Apple (no quota used).
 */
export function warmUpPlaceSearch(): void {
  if (warmedUp) return;
  warmedUp = true;
  void supabase.functions.invoke('apple-maps', { body: { action: 'search', query: '' } }).catch(() => {
    warmedUp = false;
  });
}

// ---------------------------------------------------------------------
// Details (resolve)
// ---------------------------------------------------------------------

// Short in-memory copy, so the same place isn't asked for twice while a
// screen is open (the only client-side copy of Apple-derived details;
// nothing is persisted). Details are resolved only for places the signed-in
// person can see, so the copy belongs to one account:
//   * every request is tagged with the account "generation" it was made in;
//     a request that finishes after sign-out or an account switch is thrown
//     away and can't fill the next account's copy or remove its requests;
//   * sign-out and account changes empty it straight away (auth listener),
//     not only on the next lookup;
//   * entries are deleted when they expire, and the copy is capped.
const memory = new Map<string, { place: ApplePlace; until: number }>();
export const APPLE_PLACE_MEMORY_TTL_MS = 15 * 60 * 1000;
const MEMORY_MAX_ENTRIES = 500;
const RESOLVE_CHUNK = 200;
let memoryOwner: string | null = null;
let generation = 0;
const inFlight = new Map<string, Promise<void>>();

function setOwner(owner: string | null) {
  if (owner === memoryOwner) return;
  memory.clear();
  inFlight.clear();
  memoryOwner = owner;
  generation += 1;
}

/** Empties the copy now (sign-out). */
export function clearApplePlaceMemory(): void {
  memory.clear();
  inFlight.clear();
  memoryOwner = null;
  generation += 1;
}

function pruneMemory(now: number) {
  for (const [id, entry] of memory) if (entry.until <= now) memory.delete(id);
  // Oldest first (insertion order) once over the cap.
  while (memory.size > MEMORY_MAX_ENTRIES) memory.delete(memory.keys().next().value as string);
}

try {
  supabase.auth.onAuthStateChange?.((_event, session) => setOwner(session?.user?.id ?? null));
} catch {
  // Test doubles without an auth listener: the per-call check below still applies.
}

/** For tests: how many entries the copy holds. */
export function applePlaceMemorySize(): number {
  return memory.size;
}

/**
 * Details for a set of Apple place IDs. Unknown or unavailable IDs are
 * simply absent from the result; callers fall back to the item's own
 * label.
 */
export async function resolveApplePlaces(ids: readonly (string | null | undefined)[]): Promise<Record<string, ApplePlace>> {
  // Apple-derived details are only resolved for signed-in people. Signed
  // out, callers show the item's own saved label.
  const { data: sessionData } = await supabase.auth.getSession();
  setOwner(sessionData.session?.user?.id ?? null);
  if (!memoryOwner) return {};
  const myGeneration = generation;

  const now = Date.now();
  pruneMemory(now);
  const unique = Array.from(new Set(ids.filter((id): id is string => !!id)));
  const out: Record<string, ApplePlace> = {};
  const needed: string[] = [];

  for (const id of unique) {
    const hit = memory.get(id);
    if (hit) out[id] = hit.place;
    else needed.push(id);
  }

  // Join requests already in flight for the same IDs instead of repeating them.
  const waits: Promise<void>[] = [];
  const toRequest: string[] = [];
  for (const id of needed) {
    const pending = inFlight.get(id);
    if (pending) waits.push(pending);
    else toRequest.push(id);
  }

  for (let i = 0; i < toRequest.length; i += RESOLVE_CHUNK) {
    const chunk = toRequest.slice(i, i + RESOLVE_CHUNK);
    const request: Promise<void> = invoke<{ places: Record<string, ApplePlace> }>(
      { action: 'resolve', ids: chunk },
      "Couldn't load place details.",
    )
      .then((result) => {
        if (myGeneration !== generation) return; // another account by now
        const until = Date.now() + APPLE_PLACE_MEMORY_TTL_MS;
        for (const [id, place] of Object.entries(result.places ?? {})) memory.set(id, { place, until });
        pruneMemory(Date.now());
      })
      .catch((err) => {
        console.error('resolveApplePlaces failed:', err);
      })
      .finally(() => {
        // Only remove our own entries: a newer request may hold these IDs now.
        for (const id of chunk) if (inFlight.get(id) === request) inFlight.delete(id);
      });
    for (const id of chunk) inFlight.set(id, request);
    waits.push(request);
  }

  await Promise.all(waits);
  if (myGeneration !== generation) return {}; // signed out or switched while waiting
  for (const id of needed) {
    const hit = memory.get(id);
    if (hit) out[id] = hit.place;
  }
  return out;
}

/** The location fields of any saved item (restaurant, list item, shared item). */
export interface PlaceFields {
  apple_place_id?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

/**
 * Fills in address and coordinates for items saved from Apple Maps, which
 * store only the Apple place ID. Anything the user entered themselves
 * (a typed address, a pin they placed) wins over Apple's details. The
 * item's own name - the user's label for the place - is never replaced.
 */
/** Which displayed fields came from Apple rather than from the saved row. */
export interface AppleFilled {
  address: boolean;
  pin: boolean;
}

export async function withApplePlaceDetails<T extends PlaceFields>(
  rows: T[],
): Promise<(T & { appleFilled?: AppleFilled; countryCode?: string | null })[]> {
  const ids = rows.map((r) => r.apple_place_id).filter((id): id is string => !!id);
  if (ids.length === 0) return rows;
  const places = await resolveApplePlaces(ids);
  return rows.map((row) => {
    const place = row.apple_place_id ? places[row.apple_place_id] : undefined;
    if (!place) return row;
    const hasOwnPin = row.latitude != null && row.longitude != null;
    const fillAddress = !row.address && !!place.address;
    const fillPin = !hasOwnPin && place.latitude != null && place.longitude != null;
    return {
      ...row,
      address: fillAddress ? place.address : row.address,
      latitude: fillPin ? place.latitude : row.latitude,
      longitude: fillPin ? place.longitude : row.longitude,
      appleFilled: { address: fillAddress, pin: fillPin },
      countryCode: place.countryCode,
    };
  });
}

/**
 * The address to show on a list card (CP10, Apple Maps gate D): only what
 * the person saved themselves. Apple-derived details are shown when a place
 * is opened, next to a compact Apple map, not on every card in a list.
 */
export function cardAddress(row: { address?: string | null; appleFilled?: AppleFilled }): string | null {
  if (row.appleFilled?.address) return null;
  return row.address ?? null;
}

/**
 * Location columns to write back when editing an item that was shown with
 * Apple's details filled in. Apple-supplied values the user left alone are
 * not written to the row (they'd become permanent copies); anything the
 * user changed is theirs and is saved.
 */
export function placeColumnsForEdit(
  row: PlaceFields & { appleFilled?: AppleFilled },
  form: { address?: string | null; latitude?: number | null; longitude?: number | null },
): { address: string | null; latitude: number | null; longitude: number | null } {
  const typed = form.address?.trim() || null;
  const latitude = form.latitude ?? null;
  const longitude = form.longitude ?? null;
  if (!row.apple_place_id || !row.appleFilled) return { address: typed, latitude, longitude };

  const addressUnchanged = typed === (row.address?.trim() || null);
  const pinUnchanged = latitude === (row.latitude ?? null) && longitude === (row.longitude ?? null);
  const dropPin = row.appleFilled.pin && pinUnchanged;
  return {
    address: row.appleFilled.address && addressUnchanged ? null : typed,
    latitude: dropPin ? null : latitude,
    longitude: dropPin ? null : longitude,
  };
}

/** Location columns shared by restaurants, list items and shared items. */
export interface LocationColumns {
  apple_place_id: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** What a place picked from search contributes to a save. */
export interface PickedPlace {
  applePlaceId: string | null;
  /** The address Apple showed when it was picked (not stored). */
  appleAddress: string | null;
}

/**
 * The location columns to store for a new or edited item.
 *
 * For a place picked from Apple Maps, only the Apple place ID is kept -
 * Apple's address and coordinates are shown from the short-lived cache
 * instead (see withApplePlaceDetails). If the user typed over the address,
 * what they typed is theirs and is kept. Manually entered places store
 * whatever the user entered.
 */
export function placeColumnsForSave(
  picked: PickedPlace | null,
  form: { address?: string | null; latitude?: number | null; longitude?: number | null },
): LocationColumns {
  const typedAddress = form.address?.trim() || null;
  if (picked?.applePlaceId) {
    const editedAddress =
      typedAddress && typedAddress !== (picked.appleAddress ?? '').trim() ? typedAddress : null;
    return {
      apple_place_id: picked.applePlaceId,
      address: editedAddress,
      latitude: null,
      longitude: null,
    };
  }
  return {
    apple_place_id: null,
    address: typedAddress,
    latitude: form.latitude ?? null,
    longitude: form.longitude ?? null,
  };
}

/**
 * Location columns for any add/edit form:
 *  - a place picked from search in this session -> Apple ID only
 *  - editing an existing item, nothing new picked -> keep its Apple ID and
 *    write back only what the user changed (placeColumnsForEdit)
 *  - otherwise -> whatever the user typed
 */
export function locationColumns(
  picked: PickedPlace | null,
  editRow: (PlaceFields & { appleFilled?: AppleFilled }) | null | undefined,
  form: { address?: string | null; latitude?: number | null; longitude?: number | null },
): LocationColumns {
  if (picked?.applePlaceId) return placeColumnsForSave(picked, form);
  if (editRow) {
    return { apple_place_id: editRow.apple_place_id ?? null, ...placeColumnsForEdit(editRow, form) };
  }
  return placeColumnsForSave(null, form);
}

// ---------------------------------------------------------------------
// MapKit JS
// ---------------------------------------------------------------------

// MapKit JS ships without bundled types; this file is the only place that
// touches the global directly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MapKit = any;

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mapkit?: any;
    __afiyeatMapKitLoaded?: () => void;
  }
}

const MAPKIT_SRC = 'https://cdn.apple-mapkit.com/mk/6/mapkit.core.js';
// services: place and area search on Explore's map (CP3), straight from MapKit JS.
const MAPKIT_LIBRARIES = ['map', 'annotations', 'services'];
let mapkitPromise: Promise<MapKit> | null = null;

async function fetchMapKitToken(): Promise<string> {
  const { token } = await invoke<{ token: string; expiresAt: number }>(
    { action: 'mapkit-token' },
    "Couldn't load the map.",
  );
  return token;
}

/**
 * Loads and initialises MapKit JS once per page. MapKit calls the
 * authorization callback again by itself whenever its token expires, so
 * long-lived sessions keep working.
 */
export function loadMapKit(): Promise<MapKit> {
  if (mapkitPromise) return mapkitPromise;

  mapkitPromise = new Promise<MapKit>((resolve, reject) => {
    const finish = async () => {
      const mk = window.mapkit;
      if (!mk) {
        reject(new Error('MapKit JS failed to load.'));
        return;
      }
      try {
        mk.init({
          authorizationCallback: (done: (token: string) => void) => {
            fetchMapKitToken()
              .then(done)
              .catch((err) => console.error('MapKit token failed:', err));
          },
          language: 'en',
        });
        await mk.load(MAPKIT_LIBRARIES);
        resolve(mk);
      } catch (err) {
        reject(err);
      }
    };

    if (window.mapkit?.Map) {
      void finish();
      return;
    }

    window.__afiyeatMapKitLoaded = () => void finish();
    const script = document.createElement('script');
    script.src = MAPKIT_SRC;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.dataset.callback = '__afiyeatMapKitLoaded';
    script.dataset.libraries = MAPKIT_LIBRARIES.join(',');
    script.onerror = () => reject(new Error("Couldn't reach Apple Maps."));
    document.head.appendChild(script);
  }).catch((err) => {
    // Let a later attempt try again (e.g. after the connection comes back).
    mapkitPromise = null;
    throw err;
  });

  return mapkitPromise;
}
