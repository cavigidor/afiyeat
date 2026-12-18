// Place-detail resolution for the apple-maps function, kept free of Deno and
// Supabase imports so its rules can be tested directly (tests/appleMapsResolve.test.ts).
//
// Release rules (CP15):
//   * The server keeps NO shared copy of Apple place details unless
//     APPLE_PLACE_CACHE_HOURS is set to a valid number above 0. Missing,
//     empty or invalid values mean 0.
//   * Only places the caller can see in the app are looked up. If that check
//     is unavailable or fails, nothing is looked up (fail closed).
//   * Apple is asked in batches of RESOLVE_BATCH IDs; each batch is one
//     service call against the daily cap. When the cap or Apple's own limit
//     is reached, what was resolved so far is returned and the rest is
//     reported as missing, with `limited: true`, so the app shows its saved
//     labels rather than an error.

export const RESOLVE_BATCH = 20;
export const MAX_RESOLVE_IDS = 200;
export const ID_PATTERN = /^[A-Za-z0-9._-]{4,80}$/;

export interface PlaceDetails {
  id: string;
  name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  category: string | null;
  countryCode: string | null;
}

export interface ResolveResult {
  places: Record<string, PlaceDetails>;
  missing: string[];
  /** Some places weren't looked up because a quota was reached or Apple was unavailable. */
  limited?: boolean;
  /** The visibility check failed, so nothing was looked up. */
  unavailable?: boolean;
}

export interface ResolveDeps {
  /** Which of these IDs the caller can see (runs as the caller). Throws or rejects on failure. */
  visibleIds(ids: string[]): Promise<string[]>;
  /** Cached rows fetched within the last `hours`. Only called when hours > 0. */
  readCache(ids: string[], hours: number): Promise<PlaceDetails[]>;
  /** Writes rows that expire after `hours`. Only called when hours > 0. */
  writeCache(rows: PlaceDetails[], hours: number): Promise<void>;
  /** One Apple service call for up to RESOLVE_BATCH IDs. Throws QuotaError when a limit is reached. */
  fetchBatch(ids: string[]): Promise<Array<PlaceDetails & { alternateIds?: string[] }>>;
  log?(message: string): void;
}

export class QuotaError extends Error {}

/** APPLE_PLACE_CACHE_HOURS: 0 unless it is a valid number above 0 (at most 24). */
export function cacheHoursFrom(raw: string | undefined | null): number {
  if (raw == null || raw.trim() === "") return 0;
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(v, 24);
}

export function cleanIds(ids: unknown): string[] {
  return Array.from(
    new Set((Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === "string" && ID_PATTERN.test(id))),
  ).slice(0, MAX_RESOLVE_IDS);
}

export async function resolvePlaces(rawIds: unknown, cacheHours: number, deps: ResolveDeps): Promise<ResolveResult> {
  const log = deps.log ?? (() => {});
  let requested = cleanIds(rawIds);
  if (requested.length === 0) return { places: {}, missing: [] };

  // Fail closed: no visibility answer, no lookup.
  let allowed: Set<string>;
  try {
    allowed = new Set(await deps.visibleIds(requested));
  } catch (err) {
    log(`visibility check failed: ${err instanceof Error ? err.message : String(err)}`);
    return { places: {}, missing: requested, unavailable: true };
  }
  requested = requested.filter((id) => allowed.has(id));
  if (requested.length === 0) return { places: {}, missing: [] };

  const places: Record<string, PlaceDetails> = {};
  if (cacheHours > 0) {
    try {
      for (const row of await deps.readCache(requested, cacheHours)) places[row.id] = row;
    } catch (err) {
      log(`cache read failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const toFetch = requested.filter((id) => !places[id]);
  let limited = false;
  for (let i = 0; i < toFetch.length; i += RESOLVE_BATCH) {
    const batch = toFetch.slice(i, i + RESOLVE_BATCH);
    let results;
    try {
      results = await deps.fetchBatch(batch);
    } catch (err) {
      // Partial results are better than none; the rest stay "missing".
      limited = true;
      log(`place lookup stopped: ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
    const rows: PlaceDetails[] = [];
    for (const r of results) {
      // A place can come back under a newer ID; map it to the requested one.
      const answers = batch.find((id) => id === r.id || (r.alternateIds ?? []).includes(id)) ?? r.id;
      const { alternateIds: _alt, ...details } = r;
      places[answers] = { ...details, id: answers };
      rows.push(places[answers]);
    }
    if (cacheHours > 0 && rows.length > 0) {
      try {
        await deps.writeCache(rows, cacheHours);
      } catch (err) {
        log(`cache write failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const result: ResolveResult = { places, missing: requested.filter((id) => !places[id]) };
  if (limited) result.limited = true;
  return result;
}
