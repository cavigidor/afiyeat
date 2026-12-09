/**
 * CP6: achievements read only the signed-in person's rows, in one batched read per table (paged past
 * 1000 rows); a failure is an error, and a missing item-details table means "not available", not zero.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as unknown[][], rows: {} as Record<string, unknown[]>, errors: {} as Record<string, unknown> }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: string) => { h.calls.push([table, 'eq', c, v]); return q; };
      q.order = () => q;
      q.range = async (from: number, to: number) => {
        h.calls.push([table, 'range', from, to]);
        if (h.errors[table]) return { data: null, error: h.errors[table], status: (h.errors[table] as { code: string }).code === 'PGRST205' ? 404 : 500 };
        return { data: (h.rows[table] ?? []).slice(from, to + 1), error: null };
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
});

describe('fetchAchievementData', () => {
  it('asks only for the signed-in person\'s rows, one read per table', async () => {
    await fetchAchievementData('me');
    const eqs = h.calls.filter((c) => c[1] === 'eq');
    expect(eqs).toEqual([
      ['restaurants', 'eq', 'user_id', 'me'], ['custom_lists', 'eq', 'user_id', 'me'], ['custom_list_items', 'eq', 'user_id', 'me'],
      ['custom_list_statuses', 'eq', 'user_id', 'me'], ['custom_list_item_owner_values', 'eq', 'user_id', 'me'],
    ]);
    expect(h.calls.filter((c) => c[1] === 'range')).toHaveLength(5);
  });

  it('pages past 1000 rows instead of silently stopping there', async () => {
    h.rows.custom_list_items = Array.from({ length: 2300 }, (_, i) => ({ id: `i${i}` }));
    const d = await fetchAchievementData('me');
    expect(d.items).toHaveLength(2300);
    expect(h.calls.filter((c) => c[0] === 'custom_list_items' && c[1] === 'range')).toEqual([
      ['custom_list_items', 'range', 0, 999], ['custom_list_items', 'range', 1000, 1999], ['custom_list_items', 'range', 2000, 2999],
    ]);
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
});
