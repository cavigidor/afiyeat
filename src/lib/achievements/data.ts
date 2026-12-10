// Achievements (CP6): the person's own records, in a handful of batched reads - one per table, paged
// past the server's 1000-row limit - never one per badge or per item. Only rows owned by the signed-in
// user are asked for (and row-level security allows no others).
import { supabase } from '@/integrations/supabase/client';
import { isMissingTable, type ItemValues } from '@/lib/itemDetails';
import { readAllPages } from '@/lib/pagedRead';
import type { AchievementData, ItemRow, ListRow, RestaurantRow, StatusRow } from './compute';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;

/** Every row, a page at a time (CP15: continues past short pages; a failure is thrown). */
const all = <T,>(query: () => Builder) => readAllPages<T>(query);

export async function fetchAchievementData(userId: string): Promise<AchievementData> {
  const db = supabase as unknown as { from: (t: string) => Builder };
  const optional = <T,>(p: Promise<T>) => p.catch((error) => {
    if (isMissingTable(error, error?.status)) return null;
    throw error;
  });
  const [restaurants, lists, items, statuses, values, restaurantValues] = await Promise.all([
    all<RestaurantRow>(() => db.from('restaurants').select('id, name, address, latitude, longitude, apple_place_id, place_id, category, status').eq('user_id', userId).order('id')),
    all<ListRow>(() => db.from('custom_lists').select('id, icon, name').eq('user_id', userId).order('id')),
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
  // Afiyeat Picks (CP11) are editorial work, not the curator's own experiences: their lists and items are
  // left out. CP15: asked owner-specifically (my_official_list_ids). Where official collections aren't set
  // up on this backend, none can exist; a temporary failure fails the whole read - statistics and badges
  // are never computed with editorial items mistakenly counted.
  const editorial = await myOfficialListIds();
  const ownLists = editorial.size ? lists.filter((l) => !editorial.has(l.id)) : lists;
  const ownItems = editorial.size ? items.filter((i) => !editorial.has(i.list_id)) : items;
  return { restaurants, lists: ownLists, items: ownItems, statuses, values, restaurantValues };
}

const isMissingFunction = (error: { code?: string; message?: string } | null, status?: number) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || (status === 404 && /function/i.test(error.message ?? '')));

/** The signed-in person's own lists that are official collections. */
export async function myOfficialListIds(): Promise<Set<string>> {
  const rpc = (supabase as unknown as { rpc: (f: string, a?: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null; status?: number }> }).rpc;
  const { data, error, status } = await rpc.call(supabase, 'my_official_list_ids');
  if (error) {
    if (isMissingFunction(error, status)) return new Set(); // not configured on this backend
    throw Object.assign(new Error(error.message ?? 'Request failed'), { code: error.code, status });
  }
  const rows = Array.isArray(data) ? data : [];
  return new Set(rows.map((r) => (typeof r === 'string' ? r : (r as { my_official_list_ids?: string }).my_official_list_ids ?? '')).filter(Boolean));
}
