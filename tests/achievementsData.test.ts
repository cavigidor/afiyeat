/**
 * CP6: achievements read only the signed-in person's rows, in one batched read per table (paged past
 * 1000 rows); a failure is an error, and a missing item-details table means "not available", not zero.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as unknown[][], rows: {} as Record<string, unknown[]>, errors: {} as Record<string, unknown>, limit: 0, rpc: null as null | ((f: string, a: unknown) => unknown) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: async (f: string, a: unknown) => (h.rpc ? h.rpc(f, a) : { data: [], error: null }),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: string) => { h.calls.push([table, 'eq', c, v]); return q; };
      q.order = () => q;
      q.range = async (from: number, to: number) => {
        h.calls.push([table, 'range', from, to]);
        if (h.errors[table]) return { data: null, error: h.errors[table], status: (h.errors[table] as { code: string }).code === 'PGRST205' ? 404 : 500 };
        const end = h.limit ? Math.min(to + 1, from + h.limit) : to + 1;
        return { data: (h.rows[table] ?? []).slice(from, end), error: null };
      };
      return q;
    },
  },
}));

import { fetchAchievementData } from '@/lib/achievements/data';

beforeEach(() => {
  h.calls = [];
  h.rows = {};
  h.errors = {};
  h.rpc = null;
  h.limit = 0;
});

describe('fetchAchievementData', () => {
  it('asks only for the signed-in person\'s rows, one read per table', async () => {
    await fetchAchievementData('me');
    const eqs = h.calls.filter((c) => c[1] === 'eq');
    expect(eqs).toEqual([
      ['restaurants', 'eq', 'user_id', 'me'], ['custom_lists', 'eq', 'user_id', 'me'], ['custom_list_items', 'eq', 'user_id', 'me'],
      ['custom_list_statuses', 'eq', 'user_id', 'me'], ['custom_list_item_owner_values', 'eq', 'user_id', 'me'],
      ['restaurant_owner_values', 'eq', 'user_id', 'me'], // CP9: My Restaurants Cuisine
    ]);
    expect(h.calls.filter((c) => c[1] === 'range')).toHaveLength(6);
  });

  it('pages past 1000 rows instead of silently stopping there', async () => {
    h.rows.custom_list_items = Array.from({ length: 2300 }, (_, i) => ({ id: `i${i}` }));
    const d = await fetchAchievementData('me');
    expect(d.items).toHaveLength(2300);
    expect(h.calls.filter((c) => c[0] === 'custom_list_items' && c[1] === 'range')).toEqual([
      ['custom_list_items', 'range', 0, 999], ['custom_list_items', 'range', 1000, 1999], ['custom_list_items', 'range', 2000, 2999],
      ['custom_list_items', 'range', 2300, 3299], // CP15: only an empty page ends the read
    ]);
  });

  it('CP15: a backend that returns fewer rows than asked (a smaller response limit) is read to the end', async () => {
    h.limit = 400;
    h.rows.custom_list_items = Array.from({ length: 1100 }, (_, i) => ({ id: `i${String(i).padStart(4, '0')}` }));
    const d = await fetchAchievementData('me');
    expect(d.items.map((i) => i.id)).toEqual(h.rows.custom_list_items.map((i) => (i as { id: string }).id));
    expect(h.calls.filter((c) => c[0] === 'custom_list_items' && c[1] === 'range').map((c) => c[2])).toEqual([0, 400, 800, 1100]);
  });

  it('a failed read throws (shown as an error, never as zero progress)', async () => {
    h.errors.custom_list_items = { code: '500', message: 'boom' };
    await expect(fetchAchievementData('me')).rejects.toThrow('boom');
  });

  it('without the item-details table, values are null ("not available"); other details failures throw', async () => {
    h.errors.custom_list_item_owner_values = { code: 'PGRST205', message: 'Could not find the table' };
    expect((await fetchAchievementData('me')).values).toBeNull();
    h.errors.custom_list_item_owner_values = { code: '500', message: 'timeout' };
    await expect(fetchAchievementData('me')).rejects.toThrow('timeout');
  });

  it('values are keyed by item', async () => {
    h.rows.custom_list_item_owner_values = [{ item_id: 'a', values: { c_cuisine: 'Thai' } }];
    expect((await fetchAchievementData('me')).values).toEqual({ a: { c_cuisine: 'Thai' } });
  });

  it('CP9: My Restaurants cuisines are keyed by restaurant; a missing table is "not available"', async () => {
    h.rows.restaurant_owner_values = [{ restaurant_id: 'r1', values: { c_cuisine: 'Thai' } }];
    expect((await fetchAchievementData('me')).restaurantValues).toEqual({ r1: { c_cuisine: 'Thai' } });
    h.errors.restaurant_owner_values = { code: 'PGRST205', message: 'Could not find the table' };
    expect((await fetchAchievementData('me')).restaurantValues).toBeNull();
    h.errors.restaurant_owner_values = { code: '500', message: 'timeout' };
    await expect(fetchAchievementData('me')).rejects.toThrow('timeout');
  });

  it('CP15: the person\'s own Afiyeat Picks lists (owner-specific lookup) never count toward their statistics', async () => {
    h.rows.custom_lists = [{ id: 'mine' }, { id: 'pick' }];
    h.rows.custom_list_items = [{ id: 'a', list_id: 'mine' }, { id: 'b', list_id: 'pick' }];
    const seen: unknown[] = [];
    h.rpc = (f, a) => { seen.push([f, a]); return { data: ['pick'], error: null }; };
    const d = await fetchAchievementData('me');
    expect(seen.map((c) => (c as unknown[])[0])).toEqual(['my_official_list_ids']);
    expect(d.lists.map((l) => l.id)).toEqual(['mine']);
    expect(d.items.map((i) => i.id)).toEqual(['a']);
  });

  it('CP15: official collections not set up on this backend: nothing to leave out', async () => {
    h.rows.custom_list_items = [{ id: 'a', list_id: 'mine' }];
    h.rows.custom_lists = [{ id: 'mine' }];
    h.rpc = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_official_list_ids' }, status: 404 });
    expect((await fetchAchievementData('me')).items).toHaveLength(1);
  });

  it('CP15: a temporary lookup failure fails the read - never statistics with editorial items counted', async () => {
    h.rows.custom_list_items = [{ id: 'b', list_id: 'pick' }];
    h.rpc = () => ({ data: null, error: { code: '503', message: 'Service unavailable' }, status: 503 });
    await expect(fetchAchievementData('me')).rejects.toThrow('Service unavailable');
    h.rpc = () => ({ data: null, error: { message: 'TypeError: Load failed' } });
    await expect(fetchAchievementData('me')).rejects.toThrow('Load failed');
  });

  it('CP15: item details and My Restaurants cuisine are available independently', async () => {
    h.errors.custom_list_item_owner_values = { code: 'PGRST205', message: 'Could not find the table' };
    h.rows.restaurant_owner_values = [{ restaurant_id: 'r1', values: { c_cuisine: 'Thai' } }];
    const d = await fetchAchievementData('me');
    expect(d.values).toBeNull();
    expect(d.restaurantValues).toEqual({ r1: { c_cuisine: 'Thai' } });
    h.errors = { restaurant_owner_values: { code: 'PGRST205', message: 'Could not find the table' } };
    h.rows.custom_list_item_owner_values = [{ item_id: 'a', values: { c_country: 'Japan' } }];
    const e = await fetchAchievementData('me');
    expect(e.values).toEqual({ a: { c_country: 'Japan' } });
    expect(e.restaurantValues).toBeNull();
  });
});
