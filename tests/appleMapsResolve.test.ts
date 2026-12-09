// @vitest-environment node
// apple-maps `resolve` rules (supabase/functions/apple-maps/resolve.ts): zero server cache by default,
// fail-closed visibility, request counts, and graceful quota exhaustion.
import { describe, expect, it, vi } from 'vitest';
import {
  cacheHoursFrom,
  QuotaError,
  RESOLVE_BATCH,
  resolvePlaces,
  type PlaceDetails,
  type ResolveDeps,
} from '../supabase/functions/apple-maps/resolve';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `I${String(i).padStart(15, '0')}`);
const details = (id: string): PlaceDetails => ({ id, name: `Place ${id}`, address: '1 St', latitude: 41, longitude: 29, category: 'Restaurant', countryCode: 'US' });

function deps(over: Partial<ResolveDeps> = {}) {
  const d = {
    visibleIds: vi.fn(async (x: string[]) => x),
    readCache: vi.fn(async () => [] as PlaceDetails[]),
    writeCache: vi.fn(async () => {}),
    fetchBatch: vi.fn(async (x: string[]) => x.map(details)),
    ...over,
  };
  return d;
}

describe('APPLE_PLACE_CACHE_HOURS', () => {
  it('is 0 (no shared cache) when missing, empty, invalid, zero or negative', () => {
    for (const raw of [undefined, null, '', '  ', 'abc', 'NaN', 'Infinity', '0', '-3']) expect(cacheHoursFrom(raw as string)).toBe(0);
  });
  it('accepts a valid positive number, capped at 24', () => {
    expect(cacheHoursFrom('1')).toBe(1);
    expect(cacheHoursFrom('0.5')).toBe(0.5);
    expect(cacheHoursFrom('48')).toBe(24);
  });
});

describe('resolvePlaces', () => {
  it('with the release setting (0) never reads or writes the shared cache', async () => {
    const d = deps();
    const r = await resolvePlaces(ids(3), 0, d);
    expect(Object.keys(r.places)).toHaveLength(3);
    expect(d.readCache).not.toHaveBeenCalled();
    expect(d.writeCache).not.toHaveBeenCalled();
  });

  it('fails closed when the visibility check errors: nothing is looked up', async () => {
    const d = deps({ visibleIds: vi.fn(async () => { throw new Error('function apple_place_ids_visible does not exist'); }) });
    const r = await resolvePlaces(ids(5), 0, d);
    expect(r).toEqual({ places: {}, missing: ids(5), unavailable: true });
    expect(d.fetchBatch).not.toHaveBeenCalled();
  });

  it('only looks up places the caller can see', async () => {
    const d = deps({ visibleIds: vi.fn(async (x: string[]) => x.slice(0, 2)) });
    const r = await resolvePlaces(ids(5), 0, d);
    expect(Object.keys(r.places)).toEqual(ids(2));
    expect(d.fetchBatch).toHaveBeenCalledWith(ids(2));
    expect(r.missing).toEqual([]); // invisible IDs aren't reported back either
  });

  it('request counts: one Apple call per 20 visible IDs, at most 200 IDs (10 calls) per request', async () => {
    for (const [n, calls] of [[1, 1], [20, 1], [21, 2], [60, 3], [200, 10], [450, 10]] as const) {
      const d = deps();
      await resolvePlaces(ids(n), 0, d);
      expect(d.fetchBatch).toHaveBeenCalledTimes(calls);
    }
    expect(RESOLVE_BATCH).toBe(20);
  });

  it('drops malformed and duplicate IDs before anything else', async () => {
    const d = deps();
    await resolvePlaces(['ok_1234', 'ok_1234', '../etc', '', 42, null, 'x'], 0, d);
    expect(d.visibleIds).toHaveBeenCalledWith(['ok_1234']);
  });

  it('quota reached part-way: returns what it has, the rest missing, limited: true', async () => {
    let n = 0;
    const d = deps({
      fetchBatch: vi.fn(async (x: string[]) => {
        if (++n > 2) throw new QuotaError("Afiyeat's daily Apple Maps cap was reached.");
        return x.map(details);
      }),
    });
    const r = await resolvePlaces(ids(100), 0, d);
    expect(Object.keys(r.places)).toHaveLength(40);
    expect(r.missing).toHaveLength(60);
    expect(r.limited).toBe(true);
    expect(d.fetchBatch).toHaveBeenCalledTimes(3); // stops at the first refusal
  });

  it('maps a place that came back under a newer ID to the requested one', async () => {
    const d = deps({ fetchBatch: vi.fn(async () => [{ ...details('NEW_0001'), alternateIds: ['OLD_0001'] }]) });
    const r = await resolvePlaces(['OLD_0001'], 0, d);
    expect(r.places.OLD_0001?.id).toBe('OLD_0001');
  });

  it('with a positive setting, uses and refreshes the cache (kept for an explicit future decision)', async () => {
    const d = deps({ readCache: vi.fn(async () => [details(ids(1)[0])]) });
    await resolvePlaces(ids(2), 1, d);
    expect(d.readCache).toHaveBeenCalledWith(ids(2), 1);
    expect(d.fetchBatch).toHaveBeenCalledWith([ids(2)[1]]);
    expect(d.writeCache).toHaveBeenCalledTimes(1);
  });
});
