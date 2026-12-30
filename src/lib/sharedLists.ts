// CP15.1: two-person shared lists, shaped like personal lists so the Lists V2 screens and editors are
// reused rather than duplicated. The configuration (name, icon, fields, statuses, categories) belongs to
// the list and is the same for both members; view and sort stay per device.
//
// Works on both database states:
//   - shared_lists_v2.sql applied: per-list statuses (label + separate meaning), categories, field
//     switches and private photos.
//   - not yet applied (older backend): two fixed statuses written through the legacy column
//     ('to_go' / 'went_to'), no categories, photos or customization. Nothing breaks; customization says
//     it needs the database update.
import { supabase } from '@/integrations/supabase/client';
import { fetchListPages } from '@/lib/listPages';
import { withApplePlaceDetails } from '@/lib/appleMaps';
import type { CustomList } from '@/components/lists/CreateListDialog';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';

// The generated Supabase types don't know the V2 tables/columns until they exist, so they're reached untyped.
type Res<T> = { data: T | null; error: { code?: string; message?: string } | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;
const db = () => supabase as unknown as { from: (t: string) => Builder };

export type StatusMeaning = 'wish' | 'done' | 'other';
export interface SharedStatus extends ManagedListStatus { meaning: StatusMeaning }

/** A shared list in the personal-list shape (price $–$$$$ and rating 0–10 are fixed for shared lists). */
export interface SharedList extends CustomList {
  kind: 'shared';
  user_a: string;
  user_b: string;
  /** false on an older backend: fixed statuses, nothing to customize. */
  v2: boolean;
}

export interface SharedItem extends CustomListItem {
  added_by: string;
  updated_at?: string;
  edit_revision?: number;
  visited_at: string | null;
  /** Legacy value, kept in step by the database (and the only one on an older backend). */
  status_legacy: 'to_go' | 'went_to';
}

/** Ids used on an older backend, where statuses aren't rows. */
export const LEGACY_TO_GO = 'legacy:to_go';
export const LEGACY_WENT_TO = 'legacy:went_to';
export const LEGACY_STATUSES: SharedStatus[] = [
  { id: LEGACY_TO_GO, name: 'To Go', sort_order: 0, meaning: 'wish' },
  { id: LEGACY_WENT_TO, name: 'Been There', sort_order: 1, meaning: 'done' },
];

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || e.code === '42703' || /does not exist|could not find/i.test(e.message ?? ''));

export const isSharedList = (l: CustomList | null | undefined): l is SharedList => (l as SharedList | null)?.kind === 'shared';

function shape(row: Record<string, unknown>, v2: boolean): SharedList {
  const b = (k: string, d: boolean) => (typeof row[k] === 'boolean' ? (row[k] as boolean) : d);
  return {
    id: row.id as string,
    name: row.name as string,
    icon: (v2 && (row.icon as string)) || '🍽️',
    color: (v2 && (row.color as string)) || '#E91E63',
    show_location: b('show_location', true),
    show_price: b('show_price', true),
    price_mode: 'dollar',
    show_rating: b('show_rating', true),
    rating_mode: 'scale_10',
    show_notes: b('show_notes', true),
    show_photos: v2 ? b('show_photos', false) : false,
    status_todo_label: 'To Go',
    status_done_label: 'Been There',
    kind: 'shared',
    user_a: row.user_a as string,
    user_b: row.user_b as string,
    v2,
  };
}

export interface SharedListData { list: SharedList; statuses: SharedStatus[]; types: ManagedListType[] }

/**
 * The list, its statuses and categories. Row-level security returns it only to its two members; null
 * for anyone else or a deleted list. A failed read throws (never shown as an empty list).
 */
export async function fetchSharedList(listId: string): Promise<SharedListData | null> {
  const listRes: Res<Record<string, unknown>> = await db().from('shared_lists').select('*').eq('id', listId).maybeSingle();
  if (listRes.error) throw listRes.error;
  if (!listRes.data) return null;
  const st: Res<SharedStatus[]> = await db().from('shared_list_statuses').select('id, name, meaning, sort_order')
    .eq('list_id', listId).order('sort_order', { ascending: true, nullsFirst: false }).order('name', { ascending: true });
  if (st.error && !missing(st.error)) throw st.error;
  // V2 only when the statuses really exist (every list has them once the update is applied).
  const v2 = !st.error && (st.data?.length ?? 0) > 0;
  let types: ManagedListType[] = [];
  if (v2) {
    const ty: Res<ManagedListType[]> = await db().from('shared_list_types').select('id, name, color, icon, sort_order')
      .eq('list_id', listId).order('sort_order', { ascending: true, nullsFirst: false }).order('name', { ascending: true });
    if (ty.error && !missing(ty.error)) throw ty.error;
    types = ty.data ?? [];
  }
  return { list: shape(listRes.data, v2), statuses: v2 ? st.data! : LEGACY_STATUSES, types };
}

/** Every item, with photos (V2), shaped for the list screens. */
export async function fetchSharedItems(list: SharedList): Promise<SharedItem[]> {
  const rows = await fetchListPages<Record<string, unknown> & { id: string }>((first, last) => db()
    .from('shared_list_items').select('*').eq('list_id', list.id)
    .order('created_at', { ascending: false }).order('id').range(first, last));
  let images: Record<string, { id: string; image_url: string }[]> = {};
  if (list.v2 && rows.length) {
    try {
      const photos = await fetchListPages<{ id: string; item_id: string; image_url: string }>((first, last) => db()
        .from('shared_list_item_images').select('id, item_id, image_url').eq('list_id', list.id)
        .order('created_at', { ascending: true }).order('id').range(first, last));
      images = photos.reduce<typeof images>((m, r) => { (m[r.item_id] ||= []).push({ id: r.id, image_url: r.image_url }); return m; }, {});
    } catch (error) {
      if (!missing(error as Parameters<typeof missing>[0])) throw error;
    }
  }
  const items: SharedItem[] = rows.map((r) => {
    const legacy = r.status === 'went_to' ? 'went_to' : 'to_go';
    return {
      id: r.id as string,
      list_id: r.list_id as string,
      name: r.name as string,
      address: (r.address as string | null) ?? null,
      latitude: (r.latitude as number | null) ?? null,
      longitude: (r.longitude as number | null) ?? null,
      apple_place_id: (r.apple_place_id as string | null) ?? null,
      price_level: (r.price_level as number | null) ?? null,
      price_manual: null,
      rating: (r.rating as number | null) ?? null,
      rating_manual: null,
      notes: (r.notes as string | null) ?? null,
      status_id: list.v2 ? ((r.status_id as string | null) ?? null) : legacy === 'went_to' ? LEGACY_WENT_TO : LEGACY_TO_GO,
      type_id: null,
      type_ids: list.v2 ? ((r.type_ids as string[] | null) ?? []) : [],
      images: images[r.id as string] ?? [],
      created_at: r.created_at as string,
      added_by: r.added_by as string,
      updated_at: r.updated_at as string,
      edit_revision: r.edit_revision as number | undefined,
      visited_at: (r.visited_at as string | null) ?? null,
      status_legacy: legacy,
    };
  });
  return withApplePlaceDetails(items);
}

/**
 * The status columns to write. On V2 the status row decides; the database keeps the legacy value in
 * step. On an older backend only the legacy value exists. A visit date is set when an item first becomes
 * "done" and never cleared (the database does the same).
 */
export function statusColumns(list: SharedList, statuses: SharedStatus[], statusId: string | null, current?: Pick<SharedItem, 'visited_at' | 'status_legacy'> | null) {
  const meaning = statuses.find((s) => s.id === statusId)?.meaning ?? 'wish';
  const legacy = meaning === 'done' ? 'went_to' : 'to_go';
  const visited = meaning === 'done' && (!current || (!list.v2 && current.status_legacy !== 'went_to' && !current.visited_at)) ? { visited_at: new Date().toISOString() } : {};
  return list.v2 ? { status_id: statusId, status: legacy, ...visited } : { status: legacy, ...visited };
}

export class SharedItemConflict extends Error {
  constructor() {
    super('Someone changed this item. Your input is still here. Reopen the item to review their changes.');
  }
}

export async function saveSharedItemChanges(
  item: SharedItem,
  patch: Record<string, unknown>,
  original?: Record<string, unknown>,
) {
  const locationKeys = ['address', 'latitude', 'longitude', 'apple_place_id'];
  const changed = (key: string) => !original || JSON.stringify(patch[key]) !== JSON.stringify(original[key]);
  const writesLocation = locationKeys.some((key) => key in patch && changed(key));
  const changes = Object.fromEntries(Object.entries(patch).filter(([key]) =>
    changed(key) || (writesLocation && locationKeys.includes(key)),
  ));
  if (!Object.keys(changes).length) return;

  const table = () => db().from('shared_list_items');
  const revisionKey = item.edit_revision === undefined ? 'updated_at' : 'edit_revision';
  const version = item[revisionKey];
  const write = async (expected: string | number | undefined) => {
    let query = table().update(changes).eq('list_id', item.list_id).eq('id', item.id);
    if (expected !== undefined) query = query.eq(revisionKey, expected);
    const field = 'status_id' in changes ? 'status_id' : 'status' in changes ? 'status' : null;
    const columns = field ? ['id', 'status', 'visited_at', revisionKey] : ['id'];
    if (field === 'status_id') columns.push(field);
    const result = await query.select(columns.join(',')).maybeSingle();
    if (result.data && (result.data.id !== item.id || (field && result.data[field] !== changes[field]))) {
      throw new SharedItemConflict();
    }
    return result;
  };

  const first = await write(version);
  if (first.error) throw first.error;
  if (first.data) return first.data;
  if (!original) throw new SharedItemConflict();

  // Automatically rebase only if all the fields we intend to write are unchanged.
  const fields = [...new Set([...Object.keys(changes), revisionKey])];
  const latest = await table().select(fields.join(',')).eq('list_id', item.list_id).eq('id', item.id).maybeSingle();
  if (latest.error) throw latest.error;
  if (!latest.data || Object.entries(changes).some(([key, value]) =>
    JSON.stringify(latest.data[key]) !== JSON.stringify(original[key]) &&
    JSON.stringify(latest.data[key]) !== JSON.stringify(value),
  )) throw new SharedItemConflict();

  const retry = await write(latest.data[revisionKey]);
  if (retry.error) throw retry.error;
  if (!retry.data) throw new SharedItemConflict();
  return retry.data;
}

export async function moveSharedItem(list: SharedList, statuses: SharedStatus[], item: SharedItem, statusId: string) {
  const row = await saveSharedItemChanges(item, statusColumns(list, statuses, statusId, item));
  if (!row) throw new SharedItemConflict();
  return {
    ...item, status_id: statusId, status_legacy: row.status, visited_at: row.visited_at,
    updated_at: row.updated_at ?? item.updated_at, edit_revision: row.edit_revision ?? item.edit_revision,
  } as SharedItem;
}

export async function runSharedPhotoCleanup() {
  try {
    const { data, error } = await supabase.functions.invoke('shared-photo-cleanup');
    return !error && data?.pending === false;
  } catch {
    return false;
  }
}

export async function removeSharedPhotoRecords(itemId: string, ids: string[]) {
  const { error } = await db().from('shared_list_item_images').delete().eq('item_id', itemId).in('id', ids);
  if (error) throw error;
  return runSharedPhotoCleanup();
}

/** Customization writes (V2 only; the database checks membership). */
export async function updateSharedList(listId: string, patch: Record<string, unknown>) {
  return db().from('shared_lists').update(patch).eq('id', listId) as Promise<Res<null>>;
}

export const SHARED_PHOTO_BUCKET = 'shared-list-images' as const;
