// My Restaurants: the optional Cuisine (CP9), owner-only, in restaurant_owner_values
// (db/proposals/my_restaurants_cuisine.sql). Same shape as list item details - "values" with the key
// c_cuisine - so achievements read both the same way.
//
// Until that table exists, reads say "not available" and the forms show no Cuisine field; nothing is
// written anywhere else (never into Notes).
import { supabase } from '@/integrations/supabase/client';
import { isMissingTable } from '@/lib/itemDetails';

export const CUISINE_KEY = 'c_cuisine';
export const CUISINE_MAX = 60;

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null; status?: number };
type Untyped = {
  from: (table: string) => {
    select: (cols: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<Result<{ values?: Record<string, unknown> } | null>> } };
    upsert: (row: unknown, opts?: { onConflict?: string }) => PromiseLike<Result<unknown>>;
    delete: () => { eq: (c: string, v: string) => PromiseLike<Result<unknown>> };
  };
};
const db = () => supabase as unknown as Untyped;
const TABLE = 'restaurant_owner_values';

export type CuisineState = { available: false } | { available: true; cuisine: string };

export async function fetchRestaurantCuisine(restaurantId: string): Promise<CuisineState> {
  const res = await db().from(TABLE).select('values').eq('restaurant_id', restaurantId).maybeSingle();
  if (res.error) {
    if (isMissingTable(res.error, res.status)) return { available: false };
    throw Object.assign(new Error(res.error.message ?? 'Request failed'), { code: res.error.code });
  }
  const v = res.data?.values?.[CUISINE_KEY];
  return { available: true, cuisine: typeof v === 'string' ? v : '' };
}

/** Whether Cuisine can be saved on this backend (checked once per screen). */
export async function cuisineAvailable(): Promise<boolean> {
  const res = await db().from(TABLE).select('restaurant_id').eq('restaurant_id', '00000000-0000-0000-0000-000000000000').maybeSingle();
  return !(res.error && isMissingTable(res.error, res.status));
}

/**
 * Saves (or clears, when blank) a restaurant's Cuisine. Returns false if it couldn't be saved; the
 * restaurant itself is already saved by then, so callers only warn.
 */
export async function saveRestaurantCuisine(userId: string, restaurantId: string, cuisine: string | null | undefined): Promise<boolean> {
  const text = (cuisine ?? '').trim().slice(0, CUISINE_MAX);
  const res = text
    ? await db().from(TABLE).upsert({ restaurant_id: restaurantId, user_id: userId, values: { [CUISINE_KEY]: text } }, { onConflict: 'restaurant_id' })
    : await db().from(TABLE).delete().eq('restaurant_id', restaurantId);
  if (!res.error) return true;
  return !text && isMissingTable(res.error, res.status); // nothing to clear where the table doesn't exist
}

/** Common one-country cuisines, offered as suggestions (typing anything else is fine). */
export const CUISINE_SUGGESTIONS = [
  'American', 'Brazilian', 'Chinese', 'Ethiopian', 'French', 'Greek', 'Indian', 'Italian', 'Japanese', 'Korean',
  'Lebanese', 'Mexican', 'Peruvian', 'Spanish', 'Thai', 'Turkish', 'Vietnamese',
];

/** Query key prefix; AchievementWatcher recalculates when anything under it changes. */
export const CUISINE_QUERY = 'restaurant-cuisine';
