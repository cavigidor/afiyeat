// Achievements (CP6): the person's own records, in a handful of batched reads - one per table, paged
// past the server's 1000-row limit - never one per badge or per item. Only rows owned by the signed-in
// user are asked for (and row-level security allows no others).
import { supabase } from '@/integrations/supabase/client';
import { isMissingTable, type ItemValues } from '@/lib/itemDetails';
import type { AchievementData, ItemRow, ListRow, RestaurantRow, StatusRow } from './compute';

const PAGE = 1000;

type Page = { data: unknown[] | null; error: { code?: string; message?: string } | null; status?: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;

/** Every row, a page at a time. A failure is thrown - never returned as "no rows". */
async function all<T>(query: () => Builder): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const res: Page = await query().range(from, from + PAGE - 1);
    if (res.error) throw Object.assign(new Error(res.error.message ?? 'Request failed'), { code: res.error.code, status: res.status });
    const page = (res.data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

export async function fetchAchievementData(userId: string): Promise<AchievementData> {
  const db = supabase as unknown as { from: (t: string) => Builder };
  const optional = <T,>(p: Promise<T>) => p.catch((error) => {
    if (isMissingTable(error, error?.status)) return null;
    throw error;
  });
  const [restaurants, lists, items, statuses, values, restaurantValues] = await Promise.all([
    all<RestaurantRow>(() => db.from('restaurants').select('id, name, address, latitude, longitude, apple_place_id, place_id, category, status').eq('user_id', userId).order('id')),
    all<ListRow>(() => db.from('custom_lists').select('id, icon').eq('user_id', userId).order('id')),
    all<ItemRow>(() => db.from('custom_list_items').select('id, list_id, name, address, latitude, longitude, apple_place_id, status_id').eq('user_id', userId).order('id')),
    all<StatusRow>(() => db.from('custom_list_statuses').select('id, list_id, name').eq('user_id', userId).order('id')),
    // Item details (Cuisine, Country, Origin). Where the tables don't exist, the badges that need them say
    // so instead of showing zero; any other failure fails the whole read.
    all<{ item_id: string; values: ItemValues }>(() => db.from('custom_list_item_owner_values').select('item_id, values').eq('user_id', userId).order('item_id'))
      .then((rows) => Object.fromEntries(rows.map((r) => [r.item_id, r.values ?? {}])))
      .catch((error) => {
        if (isMissingTable(error, error?.status)) return null;
        throw error;
      }),
    // My Restaurants Cuisine (CP9, db/proposals/my_restaurants_cuisine.sql): null where the table doesn't exist.
    optional(all<{ restaurant_id: string; values: ItemValues }>(() => db.from('restaurant_owner_values').select('restaurant_id, values').eq('user_id', userId).order('restaurant_id'))
      .then((rows) => Object.fromEntries(rows.map((r) => [r.restaurant_id, r.values ?? {}])))),
  ]);
  return { restaurants, lists, items, statuses, values, restaurantValues };
}
