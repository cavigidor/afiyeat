// Universal quick save (CP4): save something found on Explore - a map place, a list item someone
// shared, or something typed in - into a fitting list in one or two taps.
//
// Nothing here is a new saving system. Destinations come from lib/addDestinations (the universal Add
// Item's), a new list from createListFromPreset (the New list sheet's, idempotent by id), and the item
// from lib/listItemSave (every add flow's, duplicate checks included). This file only decides which
// preset fits, which lists are compatible, and which status a new item starts in.
import { fetchSharedList } from '@/lib/sharedLists';
import { supabase } from '@/integrations/supabase/client';
import type { CustomList } from '@/components/lists/CreateListDialog';
import { MORE_PRESETS, V2_PRESETS, presetForIcon, type ListPresetDef } from '@/lib/listPresets';
import { preferredPresetFor } from '@/lib/exploreFilters';
import { fetchListStatuses, type AddDestination, type AddDestinations, RESTAURANTS_DESTINATION } from '@/lib/addDestinations';
import { saveCustomListItem, saveRestaurant, saveSharedListItem, type ItemBasics, type SaveResult } from '@/lib/listItemSave';
import { createListFromPreset } from '@/lib/listCreate';

const PRESETS = [...V2_PRESETS, ...MORE_PRESETS];
export const presetByKey = (key: string | null | undefined): ListPresetDef | null => PRESETS.find((p) => p.key === key) ?? null;

/** One thing to save. Only what may be copied: never someone else's notes, rating, photos or identity. */
export interface QuickSaveItem {
  name: string;
  /** Apple Place ID: the only Apple detail that is stored (its address and pin are shown from cache). */
  appleId: string | null;
  /** Shown while saving; stored only for a place without an Apple ID. */
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Apple point-of-interest category, when the item is an Apple place. */
  category: string | null;
  /** The preset the item is known to belong to (its Explore chip, or the list it came from). */
  presetKey: string | null;
}

/**
 * The preset an item belongs to, from reliable information only: the source it came from, the chip it
 * was found under, or its Apple category. Never from its name or emoji. Null means ask the person.
 */
export function presetForItem(item: Pick<QuickSaveItem, 'presetKey' | 'category'>, filterId?: string | null): string | null {
  if (item.presetKey && presetByKey(item.presetKey)) return item.presetKey;
  if (filterId && filterId !== 'all' && presetByKey(filterId)) return filterId;
  return preferredPresetFor(item.category);
}

/** Presets whose lists also fit an item of this preset, offered as "Also fits" (never the default). */
const RELATED: Record<string, string[]> = { things_to_do: ['travel'], travel: ['things_to_do'] };

export function relatedDestinations(all: AddDestinations | undefined, presetKey: string, recent: string[]): AddDestination[] {
  return (RELATED[presetKey] ?? []).flatMap((k) => compatibleDestinations(all, k, recent).filter((d) => d.kind === 'custom'));
}

/** Most recently used first (device-local memory), then the order the lists came in. */
function byRecent(dests: AddDestination[], recent: string[]): AddDestination[] {
  const rank = (d: AddDestination) => {
    const i = recent.indexOf(d.key);
    return i === -1 ? recent.length : i;
  };
  return dests.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i).map((x) => x.d);
}

/**
 * Lists an item of this preset can go straight into: the person's own lists made from that preset (a
 * list's preset is its preset icon - older "📋" lists have none and are never matched), plus the
 * built-in My Restaurants for restaurants, so a second Restaurants list is never needed.
 */
export function compatibleDestinations(all: AddDestinations | undefined, presetKey: string, recent: string[]): AddDestination[] {
  const own = (all?.custom ?? []).filter((d) => d.kind === 'custom' && presetForIcon(d.list.icon)?.key === presetKey);
  // CP15.1: a shared list fits by its own icon too (on an older backend it has none, so it's under "Other lists").
  const shared = (all?.shared ?? []).filter((d) => d.kind === 'shared' && presetForIcon(d.icon)?.key === presetKey);
  return byRecent(presetKey === 'restaurants' ? [RESTAURANTS_DESTINATION, ...own, ...shared] : [...own, ...shared], recent);
}

/** Every other place the person can save to, when they want to choose themselves. */
export function otherDestinations(all: AddDestinations | undefined, compatible: AddDestination[], recent: string[]): AddDestination[] {
  const taken = new Set(compatible.map((d) => d.key));
  const every = [RESTAURANTS_DESTINATION, ...(all?.custom ?? []), ...(all?.shared ?? [])];
  return byRecent(every.filter((d) => !taken.has(d.key)), recent);
}

/** "Want to ..." statuses: safe to start an item in. Never a done/visited one. */
const WISHLIST = /^(want to\b|to (go|do|try|visit|watch|read)\b|planned\b|plan to\b|wishlist\b|someday\b)/i;

/**
 * The status a new item starts in, by the list's own status ids: the preset's first ("Want to Go"), else
 * any wishlist-style status the person kept or renamed to. Null when none is safe - then the person picks,
 * so nothing is ever marked as done for them.
 */
export function defaultStatusId(statuses: { id: string; name: string }[], preset: ListPresetDef | null): string | null {
  const norm = (s: string) => s.trim().toLowerCase();
  if (preset) {
    const exact = statuses.find((s) => norm(s.name) === norm(preset.statuses[0]));
    if (exact) return exact.id;
  }
  return statuses.find((s) => WISHLIST.test(s.name.trim()))?.id ?? null;
}

export function itemBasics(item: QuickSaveItem): ItemBasics {
  return {
    name: item.name.trim(),
    address: item.address,
    latitude: item.latitude,
    longitude: item.longitude,
    // An Apple place keeps only its Apple ID (placeColumnsForSave): its address/pin are not copied.
    picked: item.appleId ? { applePlaceId: item.appleId, appleAddress: item.address } : null,
  };
}

/** Save into one destination with its wishlist status. Statuses for custom lists come from the caller. */
export async function quickSave(userId: string, dest: AddDestination, item: QuickSaveItem, statusId: string | null): Promise<SaveResult> {
  const basics = itemBasics(item);
  if (dest.kind === 'restaurants') {
    return saveRestaurant(userId, basics, { status: 'to_go', folderIds: [], category: item.category });
  }
  if (dest.kind === 'custom') {
    return saveCustomListItem(userId, dest.list, basics, { statusId, typeIds: [] });
  }
  // CP15.1: with the shared list's settings, the item starts in its first "want to" status and only its
  // shown fields are written. If the settings can't be read, the database maps To Go to that status itself.
  const shared = await fetchSharedList(dest.listId).catch(() => null);
  const wish = shared?.statuses.find((s) => s.meaning === 'wish');
  if (shared && wish) return saveSharedListItem(userId, shared.list, basics, { statusId: wish.id, typeIds: [] }, shared.statuses);
  return saveSharedListItem(userId, dest.listId, basics, { status: 'to_go' });
}

/** Undo removes exactly the row this save created, and only if it's the person's own. */
export async function undoQuickSave(userId: string, dest: AddDestination, itemId: string): Promise<boolean> {
  const q =
    dest.kind === 'restaurants'
      ? supabase.from('restaurants').delete().eq('id', itemId).eq('user_id', userId)
      : dest.kind === 'custom'
        ? supabase.from('custom_list_items').delete().eq('id', itemId).eq('user_id', userId)
        : supabase.from('shared_list_items').delete().eq('id', itemId).eq('added_by', userId);
  const { error } = await q;
  return !error;
}

export type CreateAndSaveResult =
  /** Saved by this call: `id` is the row it created (safe to undo). */
  | { status: 'saved'; dest: AddDestination; id: string }
  /**
   * The item is confirmed to be in the list already - an earlier attempt's save went through even though
   * its answer was lost. Nothing new was created, so there is nothing this call may undo.
   */
  | { status: 'already-saved'; dest: AddDestination }
  | { status: 'list-failed'; error: unknown }
  /** The list exists; the item's outcome is uncertain. Retry with existingListId so no second list is made. */
  | { status: 'item-failed'; listId: string; error: unknown }
  /** The list exists but has no status to start an item in (its setup didn't finish). Nothing was saved. */
  | { status: 'setup-incomplete'; listId: string };

/**
 * Create a list from a preset (its defaults) and save the item into it. `attemptId` is the new list's id,
 * kept by the caller across retries, so a retried tap or a lost answer can never make two lists.
 */
export async function createListAndSave(
  userId: string,
  preset: ListPresetDef,
  name: string,
  item: QuickSaveItem,
  attemptId: string,
  existingListId: string | null = null,
): Promise<CreateAndSaveResult> {
  let listId = existingListId;
  if (!listId) {
    try {
      const created = await createListFromPreset(userId, preset, name, { id: attemptId });
      if (created.status === 'error') return { status: 'list-failed', error: created.error };
      listId = created.id;
    } catch (error) {
      // A thrown network error, not just a returned one: still "the list may not exist", retry the same id.
      return { status: 'list-failed', error };
    }
  }
  let dest: AddDestination;
  let statusId: string | null;
  try {
    const { data: list, error } = await supabase.from('custom_lists').select('*').eq('id', listId).eq('user_id', userId).single();
    if (error || !list) throw error ?? new Error('List not found');
    const statuses = await fetchListStatuses(listId);
    dest = { kind: 'custom', key: `custom:${listId}`, label: (list as CustomList).name, icon: preset.icon, list: list as unknown as CustomList };
    statusId = defaultStatusId(statuses, preset);
  } catch (error) {
    // Nothing was inserted yet: safe to retry with this list.
    return { status: 'item-failed', listId, error };
  }
  // Never save an item without a valid starting status (a list whose statuses didn't get created).
  if (!statusId) return { status: 'setup-incomplete', listId };
  const result = await quickSave(userId, dest, item, statusId);
  if (result.status === 'saved') return { status: 'saved', dest, id: result.id };
  // This list was made by this operation, so a matching item in it can only be an earlier attempt's.
  if (result.status === 'duplicate') return { status: 'already-saved', dest };
  return { status: 'item-failed', listId, error: result.error };
}

/**
 * Destination keys an item is already in, from the person's own saved entries: the same Apple place, or
 * (for things without one) the same name in a list. Used to mark "Saved" before anyone taps.
 */
export function savedKeysFor(
  entries: { source: 'restaurants' | 'list'; listId: string | null; appleId: string | null; name: string }[],
  item: Pick<QuickSaveItem, 'appleId' | 'name'>,
): string[] {
  const name = item.name.trim().toLowerCase();
  return entries
    .filter((e) => (item.appleId ? e.appleId === item.appleId : !e.appleId && e.name.trim().toLowerCase() === name))
    .map((e) => (e.source === 'restaurants' ? 'restaurants' : `custom:${e.listId}`));
}
