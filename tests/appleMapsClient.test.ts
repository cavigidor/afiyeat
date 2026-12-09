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

import { cardAddress, resolveApplePlaces, withApplePlaceDetails } from '@/lib/appleMaps';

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
