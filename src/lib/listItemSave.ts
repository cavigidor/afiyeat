import { saveRestaurantCuisine } from '@/lib/restaurantDetails';
import { supabase } from '@/integrations/supabase/client';
import { uploadCustomListPhotos, uploadRestaurantPhotos, uploadSharedListPhotos, type AttachOptions, type PhotoUploadResult } from '@/lib/photoUpload';
import { statusColumns, type SharedItem, type SharedList, type SharedStatus } from '@/lib/sharedLists';
import {
  isDuplicateCustomListItem,
  isDuplicateRestaurant,
  isDuplicateSharedItem,
} from '@/lib/duplicateRestaurant';
import { locationColumns, placeColumnsForSave, resolveApplePlaces, type PickedPlace } from '@/lib/appleMaps';
import type { CustomList } from '@/components/lists/CreateListDialog';

/**
 * Saving a new item to each kind of list - the one implementation used by
 * the per-list add dialogs (AddRestaurantDialog, AddCustomListItemDialog,
 * AddSharedItemDialog) and by the universal Add Item on the Lists screen.
 *
 * Each function runs the destination's duplicate check, builds the row the
 * same way its dialog always has, inserts it, warms Apple's place details
 * for an Apple-backed place, and uploads photos where the destination has
 * them. Nothing here shows UI: callers decide what to say, from the result.
 */

// Discriminated on a string (not a boolean) so it narrows without
// strictNullChecks, which this project doesn't enable.
export type SaveResult =
  | { status: 'saved'; id: string; photos: PhotoUploadResult; detailsFailed?: boolean }
  | { status: 'duplicate' }
  | { status: 'error'; error: unknown };

/** What the user entered about the thing itself, whatever list it goes to. */
export interface ItemBasics {
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Set when the place was picked from Apple search. */
  picked?: PickedPlace | null;
  /**
   * An older (pre-Apple) place id carried over from a place someone else
   * saved, so My Restaurants keeps grouping it with theirs in Explore.
   * Ignored when the place has an Apple ID.
   */
  placeId?: string | null;
  /**
   * CP15: a client-made id for the new row (Apple Notes imports). After an uncertain failure, a retry can
   * then tell for certain whether the earlier write landed (that exact row exists) or not.
   */
  id?: string;
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

// One implementation for every add/edit flow: lib/photoUpload.ts (PR #12).
// It also settles unclear network outcomes without deleting files a record
// may point at. Re-exported so existing imports from here keep working.
export {
  photoUploadWarning,
  uploadCustomListPhotos,
  uploadRestaurantPhotos,
  type PhotoUploadResult,
} from '@/lib/photoUpload';

// ---------------------------------------------------------------------------
// My Restaurants
// ---------------------------------------------------------------------------

export interface RestaurantFields {
  status: 'to_go' | 'went_to';
  folderIds: string[];
  /** Only kept for Been There, as before. */
  rating?: number | null;
  priceLevel?: number | null;
  notes?: string | null;
  /** Apple POI category of a searched place. */
  category?: string | null;
  photos?: File[];
  /** Optional Cuisine (CP9), saved owner-only in restaurant_owner_values. */
  cuisine?: string | null;
  /** Visit date for Been There. Omitted: now (as before). Null: unknown (CP12 imports never invent one). */
  visitedAt?: string | null;
}

export async function saveRestaurant(
  userId: string,
  item: ItemBasics,
  fields: RestaurantFields,
  photoOptions?: Pick<AttachOptions, 'onProgress'>,
): Promise<SaveResult> {
  try {
    const duplicate = await isDuplicateRestaurant(userId, {
      name: item.name,
      address: item.picked?.applePlaceId ? null : item.address,
      latitude: item.latitude,
      longitude: item.longitude,
      applePlaceId: item.picked?.applePlaceId,
      placeId: item.picked?.applePlaceId ? null : item.placeId ?? null,
    });
    if (duplicate) return { status: 'duplicate' };

    const { data: restaurant, error } = await supabase
      .from('restaurants')
      .insert({
        ...(item.id ? { id: item.id } : {}),
        user_id: userId,
        name: item.name.trim(),
        // Only the Apple place ID is stored for a place picked from search;
        // its address and pin are shown from Apple's short-lived cache.
        ...placeColumnsForSave(item.picked ?? null, {
          address: item.address,
          latitude: item.latitude,
          longitude: item.longitude,
        }),
        place_id: item.picked?.applePlaceId ? null : item.placeId ?? null,
        notes: fields.notes?.trim() || null,
        status: fields.status,
        folder_ids: fields.folderIds,
        category: fields.category ?? null,
        rating: fields.status === 'to_go' ? null : fields.rating || null,
        price_level: fields.priceLevel || null,
        visited_at: fields.status === 'went_to' ? (fields.visitedAt !== undefined ? fields.visitedAt : new Date().toISOString()) : null,
      })
      .select()
      .single();
    if (error) throw error;

    // Fetch Apple's details into the short-lived cache now, so the new
    // place appears on lists and maps straight away.
    if (restaurant.apple_place_id) void resolveApplePlaces([restaurant.apple_place_id]);
    const photos = await uploadRestaurantPhotos(userId, restaurant.id, fields.photos ?? [], photoOptions);
    // The place is saved either way; a Cuisine that couldn't be saved is only warned about.
    const detailsFailed = fields.cuisine?.trim() ? !(await saveRestaurantCuisine(userId, restaurant.id, fields.cuisine)) : false;
    return { status: 'saved', id: restaurant.id, photos, ...(detailsFailed ? { detailsFailed } : {}) };
  } catch (error) {
    return { status: 'error', error };
  }
}

// ---------------------------------------------------------------------------
// Custom lists (My Lists)
// ---------------------------------------------------------------------------

export interface CustomListFields {
  statusId: string | null;
  typeIds: string[];
  priceLevel?: number | null;
  /** Typed price, for lists whose price mode is "manual". */
  priceManual?: string;
  rating?: number | null;
  /** Typed rating, for lists whose rating mode is "manual". */
  ratingManual?: string;
  notes?: string | null;
  photos?: File[];
}

/**
 * The row for a custom-list item, honouring the list's settings: fields
 * the list doesn't use are stored empty, whatever the form held. Shared
 * by add and edit in AddCustomListItemDialog.
 */
export function customListItemPayload(
  list: Pick<CustomList, 'show_location' | 'show_price' | 'price_mode' | 'show_rating' | 'rating_mode' | 'show_notes'>,
  location: { apple_place_id: string | null; address: string | null; latitude: number | null; longitude: number | null },
  name: string,
  fields: CustomListFields,
) {
  // Only fields the list currently shows are written. A hidden field - or the price/rating style not
  // in use - is left out entirely rather than set to null, so hiding a field (or switching between $
  // and an amount, or 1-10 and stars) never deletes what was saved there. On insert, a left-out column
  // simply takes its default (null).
  const parsedPriceManual = fields.priceManual?.trim() ? parseFloat(fields.priceManual) : null;
  const parsedRatingManual = fields.ratingManual?.trim() ? parseFloat(fields.ratingManual) : null;
  const number = (v: number | null) => (v != null && !Number.isNaN(v) ? v : null);
  return {
    name: name.trim(),
    ...(list.show_location ? location : {}),
    type_ids: fields.typeIds,
    ...(list.show_price && list.price_mode === 'dollar' ? { price_level: fields.priceLevel ?? null } : {}),
    ...(list.show_price && list.price_mode === 'manual' ? { price_manual: number(parsedPriceManual) } : {}),
    ...(list.show_rating && list.rating_mode !== 'manual' ? { rating: fields.rating ?? null } : {}),
    ...(list.show_rating && list.rating_mode === 'manual' ? { rating_manual: number(parsedRatingManual) } : {}),
    ...(list.show_notes ? { notes: fields.notes?.trim() || null } : {}),
    status_id: fields.statusId,
  };
}

export async function saveCustomListItem(
  userId: string,
  list: CustomList,
  item: ItemBasics,
  fields: CustomListFields,
  photoOptions?: Pick<AttachOptions, 'onProgress'>,
): Promise<SaveResult> {
  try {
    const duplicate = await isDuplicateCustomListItem(list.id, {
      name: item.name,
      address: list.show_location && !item.picked?.applePlaceId ? item.address : null,
      latitude: list.show_location ? item.latitude : null,
      longitude: list.show_location ? item.longitude : null,
      applePlaceId: list.show_location ? item.picked?.applePlaceId : null,
    });
    if (duplicate) return { status: 'duplicate' };

    const location = locationColumns(item.picked ?? null, null, {
      address: item.address,
      latitude: item.latitude,
      longitude: item.longitude,
    });
    const payload = customListItemPayload(list, location, item.name, fields);
    const { data, error } = await supabase
      .from('custom_list_items')
      .insert({ ...payload, ...(item.id ? { id: item.id } : {}), list_id: list.id, user_id: userId })
      .select()
      .single();
    if (error) throw error;

    // Warm Apple's details for the saved place so it shows on the map now.
    if (payload.apple_place_id) void resolveApplePlaces([payload.apple_place_id]);
    const photos = await uploadCustomListPhotos(userId, data.id, list.show_photos ? fields.photos ?? [] : [], photoOptions);
    return { status: 'saved', id: data.id, photos };
  } catch (error) {
    return { status: 'error', error };
  }
}

// ---------------------------------------------------------------------------
// Shared lists
// ---------------------------------------------------------------------------

export interface SharedListFields {
  /** Older callers (e.g. Quick Save): the legacy value. The database puts it in the first matching status. */
  status?: 'to_go' | 'went_to';
  /** A shared list's own status (shared lists V2). */
  statusId?: string | null;
  typeIds?: string[];
  priceLevel?: number | null;
  rating?: number | null;
  notes?: string | null;
  photos?: File[];
}

/**
 * The row for a shared-list item (CP15.1), honouring the list's field switches like personal lists do:
 * a hidden field is left out entirely, so hiding never erases what either member saved. Who added it,
 * the list and the comments are never part of an edit.
 */
export function sharedListItemPayload(
  list: SharedList | null,
  statuses: SharedStatus[],
  location: { apple_place_id: string | null; address: string | null; latitude: number | null; longitude: number | null },
  name: string,
  fields: SharedListFields,
  current?: Pick<SharedItem, 'visited_at' | 'status_legacy'> | null,
) {
  const show = (k: 'show_location' | 'show_price' | 'show_rating' | 'show_notes') => (list ? list[k] : true);
  const status = list && fields.statusId !== undefined
    ? statusColumns(list, statuses, fields.statusId ?? null, current)
    : fields.status ? { status: fields.status, ...(fields.status === 'went_to' && (!current || (!list?.v2 && current.status_legacy !== 'went_to' && !current.visited_at)) ? { visited_at: new Date().toISOString() } : {}) } : {};
  return {
    name: name.trim(),
    ...(show('show_location') ? location : {}),
    ...(list?.v2 && fields.typeIds ? { type_ids: fields.typeIds } : {}),
    ...(show('show_price') && fields.priceLevel !== undefined ? { price_level: fields.priceLevel ?? null } : {}),
    ...(show('show_rating') && fields.rating !== undefined ? { rating: fields.rating ?? null } : {}),
    ...(show('show_notes') && fields.notes !== undefined ? { notes: fields.notes?.trim() || null } : {}),
    ...status,
  };
}

/**
 * Only a member of the shared list can add to it - enforced by row-level security on shared_list_items
 * (is_shared_list_member + added_by = you). `list` is the loaded shared list when there is one (its
 * fields and statuses apply); a bare list id is accepted from callers that only know the destination.
 */
export async function saveSharedListItem(
  userId: string,
  list: SharedList | string,
  item: ItemBasics,
  fields: SharedListFields,
  statuses: SharedStatus[] = [],
  photoOptions?: Pick<AttachOptions, 'onProgress'>,
): Promise<SaveResult> {
  const listId = typeof list === 'string' ? list : list.id;
  const shared = typeof list === 'string' ? null : list;
  try {
    const duplicate = await isDuplicateSharedItem(listId, {
      name: item.name,
      latitude: item.latitude,
      longitude: item.longitude,
      applePlaceId: item.picked?.applePlaceId,
    });
    if (duplicate) return { status: 'duplicate' };

    const location = locationColumns(item.picked ?? null, null, {
      address: item.address,
      latitude: item.latitude,
      longitude: item.longitude,
    });
    const payload = sharedListItemPayload(shared, statuses, location, item.name, { status: 'to_go', ...fields });
    const { data, error } = await supabase
      .from('shared_list_items')
      // Apple-backed places store only their Apple ID (see locationColumns).
      .insert({ ...(payload as Record<string, unknown>), ...(item.id ? { id: item.id } : {}), list_id: listId, added_by: userId } as never)
      .select('id')
      .single();
    if (error) throw error;

    if (location.apple_place_id) void resolveApplePlaces([location.apple_place_id]);
    const photos = shared?.v2 && shared.show_photos && fields.photos?.length
      ? await uploadSharedListPhotos(userId, listId, data.id, fields.photos, photoOptions)
      : { uploaded: 0, failed: 0 };
    return { status: 'saved', id: data.id, photos };
  } catch (error) {
    return { status: 'error', error };
  }
}
