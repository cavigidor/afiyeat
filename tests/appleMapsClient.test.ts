/**
 * CP10 Apple Maps gate B–D, client side: place details are only asked for when signed in, only through
 * the apple-maps function (never a direct place_cache read), the short in-memory copy belongs to one
 * account, and list cards show only the address the person saved themselves.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  invoke: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: h.session } }) },
    functions: { invoke: h.invoke },
    from: h.from,
  },
}));

import { applePlaceMemorySize, APPLE_PLACE_MEMORY_TTL_MS, cardAddress, clearApplePlaceMemory, resolveApplePlaces, withApplePlaceDetails } from '@/lib/appleMaps';

const PLACE = { id: 'I0000000000000A1', name: 'Mikla', address: '15 Apple St', latitude: 41, longitude: 29, category: null, countryCode: 'TR' };

beforeEach(() => {
  h.invoke.mockReset();
  h.from.mockReset();
  h.invoke.mockImplementation(async (_fn: string, { body }: { body: { ids: string[] } }) => ({
    data: { places: Object.fromEntries(body.ids.filter((id) => id === PLACE.id).map((id) => [id, PLACE])) },
    error: null,
  }));
});

describe('resolveApplePlaces', () => {
  it('asks for nothing while signed out (callers keep the saved label)', async () => {
    h.session = null;
    expect(await resolveApplePlaces([PLACE.id])).toEqual({});
    expect(h.invoke).not.toHaveBeenCalled();
    expect(h.from).not.toHaveBeenCalled();
  });

  it('signed in, resolves through the function only, never reading place_cache directly', async () => {
    h.session = { user: { id: 'u1' } };
    expect(await resolveApplePlaces([PLACE.id])).toEqual({ [PLACE.id]: PLACE });
    expect(h.invoke).toHaveBeenCalledWith('apple-maps', { body: { action: 'resolve', ids: [PLACE.id] } });
    expect(h.from).not.toHaveBeenCalled();
    // Second ask within the session comes from memory.
    await resolveApplePlaces([PLACE.id]);
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });

  it('empties the in-memory copy when the account changes', async () => {
    h.session = { user: { id: 'u2' } };
    await resolveApplePlaces([PLACE.id]);
    expect(h.invoke).toHaveBeenCalledTimes(1);
    h.session = null;
    expect(await resolveApplePlaces([PLACE.id])).toEqual({});
  });
});

describe('account isolation (CP15 fix A)', () => {
  const deferred = () => {
    let resolve!: (v: unknown) => void;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
  };

  it('a request that finishes after an account switch fills nothing and returns nothing', async () => {
    clearApplePlaceMemory();
    h.session = { user: { id: 'old' } };
    const slow = deferred();
    h.invoke.mockImplementationOnce(() => slow.promise);
    const pending = resolveApplePlaces([PLACE.id]);
    await Promise.resolve(); await Promise.resolve();
    // Switch account while the old request is in flight.
    h.session = { user: { id: 'new' } };
    const fresh = deferred();
    h.invoke.mockImplementationOnce(() => fresh.promise);
    const newer = resolveApplePlaces([PLACE.id]);
    await Promise.resolve(); await Promise.resolve();
    slow.resolve({ data: { places: { [PLACE.id]: { ...PLACE, name: 'OLD ACCOUNT COPY' } } }, error: null });
    expect(await pending).toEqual({});               // the caller never sees obsolete results
    expect(applePlaceMemorySize()).toBe(0);           // and they didn't land in the new account's copy
    fresh.resolve({ data: { places: { [PLACE.id]: PLACE } }, error: null });
    expect((await newer)[PLACE.id]?.name).toBe('Mikla');
    expect(h.invoke).toHaveBeenCalledTimes(2);        // the old completion didn't remove the new request
  });

  it('an old completion cannot remove a newer in-flight entry for the same place', async () => {
    clearApplePlaceMemory();
    h.session = { user: { id: 'a' } };
    const first = deferred();
    h.invoke.mockImplementationOnce(() => first.promise);
    const p1 = resolveApplePlaces([PLACE.id]);
    await Promise.resolve(); await Promise.resolve();
    clearApplePlaceMemory(); // sign-out ...
    h.session = { user: { id: 'a2' } }; // ... and a new sign-in
    const second = deferred();
    h.invoke.mockImplementationOnce(() => second.promise);
    const p2 = resolveApplePlaces([PLACE.id]);
    await Promise.resolve(); await Promise.resolve();
    first.resolve({ data: { places: {} }, error: null });
    await p1;
    // A third caller for the same account joins the second request instead of starting another.
    const p3 = resolveApplePlaces([PLACE.id]);
    second.resolve({ data: { places: { [PLACE.id]: PLACE } }, error: null });
    expect((await p2)[PLACE.id]).toBeTruthy();
    expect((await p3)[PLACE.id]).toBeTruthy();
    expect(h.invoke).toHaveBeenCalledTimes(2);
  });

  it('sign-out empties the copy immediately', async () => {
    clearApplePlaceMemory();
    h.session = { user: { id: 'z' } };
    await resolveApplePlaces([PLACE.id]);
    expect(applePlaceMemorySize()).toBe(1);
    clearApplePlaceMemory();
    expect(applePlaceMemorySize()).toBe(0);
  });

  it('expired entries are deleted, not just skipped', async () => {
    vi.useFakeTimers();
    try {
      clearApplePlaceMemory();
      h.session = { user: { id: 't' } };
      await resolveApplePlaces([PLACE.id]);
      expect(applePlaceMemorySize()).toBe(1);
      vi.advanceTimersByTime(APPLE_PLACE_MEMORY_TTL_MS + 1);
      h.invoke.mockImplementationOnce(async () => ({ data: { places: {} }, error: null }));
      await resolveApplePlaces(['I00000000000OTHER']);
      expect(applePlaceMemorySize()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('list cards (gate D)', () => {
  it('show only the address the person saved, never an Apple-derived one', async () => {
    h.session = { user: { id: 'u3' } };
    const [apple, own] = await withApplePlaceDetails([
      { apple_place_id: PLACE.id, address: null, latitude: null, longitude: null },
      { apple_place_id: PLACE.id, address: 'My own note address', latitude: null, longitude: null },
    ]);
    expect(apple.address).toBe('15 Apple St'); // still available when the place is opened
    expect(cardAddress(apple)).toBeNull();
    expect(cardAddress(own)).toBe('My own note address');
    expect(cardAddress({ address: 'Typed' })).toBe('Typed');
  });
});
