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

/** CP26.2: presets whose place is only ever chosen by the person (never suggested): Beers' Origin. */
export const GEO_CHOOSE_ONLY_KEY: Record<string, string> = { beers: 'c_made_in' };

export type GeoTarget =
  | { kind: 'restaurant'; restaurantId: string }
  | { kind: 'item'; listId: string; itemId: string; key: string };

/** Where an accepted place would go for a new item, or null when that item has no geographic field. */
export async function geoTargetFor(dest: { kind: 'restaurants' } | { kind: 'custom'; listId: string; listIcon: string | null }, id: string, restaurantPreset?: string): Promise<GeoTarget | null> {
  if (dest.kind === 'restaurants') return restaurantPreset === 'restaurants' ? { kind: 'restaurant', restaurantId: id } : null;
  const preset = presetForIcon(dest.listIcon)?.key ?? null;
  const key = preset ? GEO_KEY_BY_PRESET[preset] ?? GEO_CHOOSE_ONLY_KEY[preset] : undefined;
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

/** A visible text field (CP27 also uses it to decide whether a kept Google Maps link may be shown or exported). */
export const fieldOpen = (fields: FieldDef[], key: string) => fields.some((f) => f.key === key && !f.hidden && f.type === 'text');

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

    return await writeEmptyOwnerText(userId, target, value);
  } catch {
    return false;
  }
}

/**
 * CP27: the same overwrite-safe write for any text detail of a list item (here: a place's own Google Maps
 * link, key c_google_maps). Only into a defined, visible, empty field; insert-only or updated_at-guarded;
 * taken back if the field's settings change while writing. False whenever that can't be guaranteed.
 */
export async function writeEmptyOwnerText(userId: string, target: Extract<GeoTarget, { kind: 'item' }>, value: string): Promise<boolean> {
  try {
    const settings = await readSettings(target.listId);
    if (!settings || !fieldOpen(settings.fields, target.key)) return false;
    const cur: Res<{ values?: ItemValues; updated_at?: string } | null> = await db()
      .from('custom_list_item_owner_values').select('values, updated_at').eq('item_id', target.itemId).maybeSingle();
    if (cur.error) return false;
    const values = cur.data?.values ?? {};
    if (!isEmpty(values[target.key])) return false;
    const version = cur.data ? cur.data.updated_at ?? null : null;
    if (cur.data && !version) return false;
    // The database's limits for one item's details: 2,000 characters a text value, 16 KB in all.
    const next = { ...values, [target.key]: value };
    if (value.length > 2000 || new TextEncoder().encode(JSON.stringify(next)).length > 16_384) return false;
    const written = await guardedWrite('custom_list_item_owner_values', 'item_id', target.itemId, version,
      { item_id: target.itemId, list_id: target.listId, user_id: userId, values: next });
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

export const GOOGLE_MAPS_FIELD: FieldDef = { key: 'c_google_maps', label: 'Google Maps', type: 'text' };

/**
 * CP27: makes sure a list has a visible "Google Maps" text detail, to keep each imported place's own Google
 * Maps link. Uses the list's existing details settings (no new table or column):
 *  - settings already there: appends the field with an update guarded by the settings' updated_at;
 *  - no settings yet (a list without details - no fields at all): inserts settings holding only this field
 *    (insert-only, so a settings row saved meanwhile is never replaced).
 * Never un-hides a field the person hid, never exceeds the 30-field limit. True when the field is ready.
 */
export async function ensureGoogleMapsField(userId: string, listId: string): Promise<boolean> {
  try {
    const res: Res<{ fields?: FieldDef[]; updated_at?: string } | null> = await db()
      .from('custom_list_owner_settings').select('fields, updated_at').eq('list_id', listId).maybeSingle();
    if (res.error) return false;
    if (!res.data) {
      const ins: Res<{ updated_at: string } | null> = await db().from('custom_list_owner_settings')
        .insert({ list_id: listId, user_id: userId, fields: [GOOGLE_MAPS_FIELD] }).select('updated_at').maybeSingle();
      if (!ins.error && ins.data) return true;
    } else if (res.data.updated_at) {
      const fields = res.data.fields ?? [];
      if (fields.some((f) => f.key === GOOGLE_MAPS_FIELD.key)) return fieldOpen(fields, GOOGLE_MAPS_FIELD.key);
      if (fields.length >= 30) return false;
      const up: Res<{ updated_at: string }[] | null> = await db().from('custom_list_owner_settings')
        .update({ fields: [...fields, GOOGLE_MAPS_FIELD] }).eq('list_id', listId).eq('updated_at', res.data.updated_at).select('updated_at');
      if (!up.error && up.data?.length === 1) return true;
    }
    // Someone changed the settings meanwhile: look again (the field may now exist).
    const again = await readSettings(listId);
    return !!again && fieldOpen(again.fields, GOOGLE_MAPS_FIELD.key);
  } catch {
    return false;
  }
}
