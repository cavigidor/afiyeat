// CP26: writing a geographic value the person accepted (Quick Save's offer, an import's suggestions), into
// the item's existing field: My Restaurants' Cuisine, or a list item's Cuisine / Origin / Region / Country.
//
// CP26 correction - never overwrite, using only what the database already offers (no new function):
// - No details row yet: a plain INSERT (not an upsert). If the person's own save created the row in the
//   meantime, the insert fails on the primary key and nothing is written.
// - A row already exists: an UPDATE guarded by the row's `updated_at`, which the existing triggers set on
//   every save (lv2_check_owner_values; restaurant_owner_values_touch). If anything in the row changed since
//   it was read - this field or any other - no row matches and nothing is written.
// - The field must be defined, visible and empty right before writing. If the list's field settings change
//   while writing (the field is hidden, say), the value is taken back - again only if the row is untouched
//   since this write - and the suggestion counts as not applied.
// Whenever any of this can't be guaranteed, the suggestion is skipped (false) and the person's data stays as
// it is. Failure leaves the saved item as it was.
import { supabase } from '@/integrations/supabase/client';
import { presetForIcon } from '@/lib/listPresets';
import { fetchListFields, type ItemValues } from '@/lib/itemDetails';
import type { FieldDef } from '@/lib/presetFields';
import { CUISINE_MAX } from '@/lib/restaurantDetails';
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

/* eslint-disable @typescript-eslint/no-explicit-any */
type Res<T> = { data: T; error: { code?: string; message?: string } | null };
const db = () => supabase as unknown as { from: (t: string) => any };

const isEmpty = (v: unknown) => (typeof v === 'string' ? !v.trim() : v == null);

/** The list's field settings, with the version the database gave them. */
async function readSettings(listId: string): Promise<{ fields: FieldDef[]; version: string } | null> {
  const res: Res<{ fields?: FieldDef[]; updated_at?: string } | null> = await db()
    .from('custom_list_owner_settings').select('fields, updated_at').eq('list_id', listId).maybeSingle();
  if (res.error || !res.data?.updated_at) return null;
  return { fields: res.data.fields ?? [], version: res.data.updated_at };
}

const fieldOpen = (fields: FieldDef[], key: string) => fields.some((f) => f.key === key && !f.hidden && f.type === 'text');

/**
 * Writes `values` only if the row is still exactly as read (`version` = its updated_at), or - when there was
 * no row - only if none has appeared. Returns the new version, or null when nothing was written.
 */
async function guardedWrite(table: string, idColumn: string, id: string, version: string | null, row: Record<string, unknown>): Promise<string | null> {
  if (version === null) {
    const res: Res<{ updated_at: string } | null> = await db().from(table).insert(row).select('updated_at').maybeSingle();
    return res.error ? null : res.data?.updated_at ?? null; // a duplicate key: the person's own save came first
  }
  const res: Res<{ updated_at: string }[] | null> = await db().from(table)
    .update({ values: row.values }).eq(idColumn, id).eq('updated_at', version).select('updated_at');
  return !res.error && res.data?.length === 1 ? res.data[0].updated_at : null;
}

/** Writes the label into the empty field. False when it couldn't, safely, or the field isn't empty any more. */
export async function applyGeo(userId: string, target: GeoTarget, label: string): Promise<boolean> {
  const value = label.trim();
  if (!value) return false;
  try {
    if (target.kind === 'restaurant') {
      if (value.length > CUISINE_MAX) return false;
      const cur: Res<{ values?: ItemValues; updated_at?: string } | null> = await db()
        .from('restaurant_owner_values').select('values, updated_at').eq('restaurant_id', target.restaurantId).maybeSingle();
      if (cur.error) return false;
      const values = cur.data?.values ?? {};
      if (!isEmpty(values.c_cuisine)) return false;
      const version = cur.data ? cur.data.updated_at ?? null : null;
      if (cur.data && !version) return false; // can't tell whether it changed: skip
      return !!(await guardedWrite('restaurant_owner_values', 'restaurant_id', target.restaurantId, version,
        { restaurant_id: target.restaurantId, user_id: userId, values: { ...values, c_cuisine: value } }));
    }

    const settings = await readSettings(target.listId);
    if (!settings || !fieldOpen(settings.fields, target.key)) return false;
    const cur: Res<{ values?: ItemValues; updated_at?: string } | null> = await db()
      .from('custom_list_item_owner_values').select('values, updated_at').eq('item_id', target.itemId).maybeSingle();
    if (cur.error) return false;
    const values = cur.data?.values ?? {};
    if (!isEmpty(values[target.key])) return false;
    const version = cur.data ? cur.data.updated_at ?? null : null;
    if (cur.data && !version) return false;
    const written = await guardedWrite('custom_list_item_owner_values', 'item_id', target.itemId, version,
      { item_id: target.itemId, list_id: target.listId, user_id: userId, values: { ...values, [target.key]: value } });
    if (!written) return false;

    // The field settings changed while writing (hidden, renamed, removed...): take the value back, but only
    // if nobody has saved the row since this write.
    const after = await readSettings(target.listId);
    if (after && after.version === settings.version && fieldOpen(after.fields, target.key)) return true;
    const undo = { ...values };
    delete undo[target.key];
    if (version === null && Object.keys(undo).length === 0) {
      await db().from('custom_list_item_owner_values').delete().eq('item_id', target.itemId).eq('updated_at', written);
    } else {
      await db().from('custom_list_item_owner_values').update({ values: undo }).eq('item_id', target.itemId).eq('updated_at', written);
    }
    return false;
  } catch {
    return false;
  }
}
