/**
 * CP4: duplicates are judged by Apple Place ID where there is one. Two different Apple places with the
 * same name are never merged; the same Apple place is always caught.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ byApple: [] as unknown[], byName: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => {
  const q = () => {
    const chain: Record<string, unknown> = {};
    let apple = false;
    chain.select = () => chain;
    chain.eq = (col: string) => { if (col === 'apple_place_id') apple = true; return chain; };
    chain.limit = async () => ({ data: apple ? h.byApple : [], error: null });
    chain.ilike = async () => ({ data: h.byName, error: null });
    return chain;
  };
  return { supabase: { from: () => q() } };
});

import { isDuplicateCustomListItem, isDuplicateRestaurant, isDuplicateSharedItem } from '@/lib/duplicateRestaurant';

beforeEach(() => {
  h.byApple = [];
  h.byName = [];
});

describe.each([
  ['custom list', (input: Parameters<typeof isDuplicateCustomListItem>[1]) => isDuplicateCustomListItem('l', input)],
  ['shared list', (input: Parameters<typeof isDuplicateSharedItem>[1]) => isDuplicateSharedItem('s', input)],
  ['My Restaurants', (input: Parameters<typeof isDuplicateRestaurant>[1]) => isDuplicateRestaurant('me', input)],
])('%s', (_name, check) => {
  it('the same Apple place is a duplicate', async () => {
    h.byApple = [{ id: 'x' }];
    await expect(check({ name: 'Starbucks', applePlaceId: 'A1' })).resolves.toBe(true);
  });

  it('a different Apple place with the same name is not', async () => {
    h.byName = [{ id: 'x', latitude: null, longitude: null, apple_place_id: 'A2' }];
    await expect(check({ name: 'Starbucks', applePlaceId: 'A1', latitude: 41.9, longitude: -87.6 })).resolves.toBe(false);
  });

  it('a hand-typed entry with the same name and no location still counts, as before', async () => {
    h.byName = [{ id: 'x', latitude: null, longitude: null, apple_place_id: null }];
    await expect(check({ name: 'Starbucks' })).resolves.toBe(true);
  });
});
