// CP26: writing a geographic value the person accepted (Quick Save's offer, an import's suggestions), into
// the item's existing field: My Restaurants' Cuisine, or a list item's Cuisine / Origin / Region / Country.
// Only ever into an empty field - a value the person set is never replaced - and only where the list has
// that field. Failure leaves the saved item as it was.
import { supabase } from '@/integrations/supabase/client';
import { presetForIcon } from '@/lib/listPresets';
import { fetchListFields, saveItemValues, type ItemValues } from '@/lib/itemDetails';
import { CUISINE_MAX, fetchRestaurantCuisine, saveRestaurantCuisine } from '@/lib/restaurantDetails';
import { GEO_KEY_BY_PRESET } from './classify';

export type GeoTarget =
  | { kind: 'restaurant'; restaurantId: string }
  | { kind: 'item'; listId: string; itemId: string; key: string };

/** Where an accepted place would go for a new item, or null when that item has no geographic field. */
export async function geoTargetFor(dest: { kind: 'restaurants' } | { kind: 'custom'; listId: string; listIcon: string | null }, id: string, restaurantPreset?: string): Promise<GeoTarget | null> {
  if (dest.kind === 'restaurants') return restaurantPreset === 'restaurants' ? { kind: 'restaurant', restaurantId: id } : null;
  const preset = presetForIcon(dest.listIcon)?.key ?? null;
  const key = preset ? GEO_KEY_BY_PRESET[preset] : undefined;
  if (!key) return null;
  try {
    const state = await fetchListFields(dest.listId);
    return state.available && state.fields?.some((f) => f.key === key && !f.hidden) ? { kind: 'item', listId: dest.listId, itemId: id, key } : null;
  } catch {
    return null;
  }
}

type Untyped = { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { values?: ItemValues } | null; error: { code?: string; message?: string } | null; status?: number }> } } } };

/** Writes the label into the empty field. False when it couldn't, or the field already has a value. */
export async function applyGeo(userId: string, target: GeoTarget, label: string): Promise<boolean> {
  const value = label.trim();
  if (!value) return false;
  if (target.kind === 'restaurant') {
    if (value.length > CUISINE_MAX) return false;
    const current = await fetchRestaurantCuisine(target.restaurantId).catch(() => null);
    if (!current || !current.available || current.cuisine.trim()) return false;
    return saveRestaurantCuisine(userId, target.restaurantId, value);
  }
  const res = await (supabase as unknown as Untyped).from('custom_list_item_owner_values').select('values').eq('item_id', target.itemId).maybeSingle();
  if (res.error) return false;
  const values: ItemValues = res.data?.values ?? {};
  const existing = values[target.key];
  if (typeof existing === 'string' ? existing.trim() : existing != null) return false;
  const saved = await saveItemValues(userId, target.listId, target.itemId, { ...values, [target.key]: value }, !!res.data);
  return saved.ok;
}

