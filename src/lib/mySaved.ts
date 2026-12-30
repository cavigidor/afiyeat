// What the signed-in person has saved themselves, for Explore (CP3): their own places on the map
// ("Saved" filter, "Saved" badges) and their own items in the list view. Only their own rows are read
// (user_id = them; row-level security enforces the same), never anyone else's.
import { supabase } from '@/integrations/supabase/client';
import { withApplePlaceDetails } from '@/lib/appleMaps';
import { classifyPlace } from '@/lib/placeClassification';
import { presetForIcon } from '@/lib/listPresets';

export interface SavedEntry {
  /** Unique across both sources. */
  key: string;
  source: 'restaurants' | 'list';
  /** Where it opens: /my-list for My Restaurants, /my-lists/:id for a list. */
  listId: string | null;
  listName: string;
  listIcon: string;
  /** The preset the list was made from (null for older 📋 lists). */
  presetKey: string | null;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  appleId: string | null;
  status: string | null;
  /** The person's own rating as they entered it, with its scale. */
  rating: { value: number; outOf: 5 | 10 } | null;
  /** Restaurants only: what kind of place it is, from its category and name. */
  placeKinds: string[];
}

export async function fetchMySaved(userId: string): Promise<SavedEntry[]> {
  const [restaurantsRes, listsRes] = await Promise.all([
    supabase
      .from('restaurants')
      .select('id, name, address, latitude, longitude, apple_place_id, category, status, rating')
      .eq('user_id', userId),
    supabase.from('custom_lists').select('id, name, icon, rating_mode').eq('user_id', userId),
  ]);
  if (restaurantsRes.error) throw restaurantsRes.error;
  if (listsRes.error) throw listsRes.error;

  const lists = listsRes.data ?? [];
  const listIds = lists.map((l) => l.id);
  const [itemsRes, statusesRes] = listIds.length
    ? await Promise.all([
        supabase
          .from('custom_list_items')
          .select('id, list_id, name, address, latitude, longitude, apple_place_id, rating, status_id')
          .eq('user_id', userId)
          .in('list_id', listIds),
        supabase.from('custom_list_statuses').select('id, name').in('list_id', listIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (itemsRes.error) throw itemsRes.error;

  const listById = new Map(lists.map((l) => [l.id, l]));
  const statusName = new Map((statusesRes.data ?? []).map((s) => [s.id, s.name]));

  const entries: SavedEntry[] = [
    ...(restaurantsRes.data ?? []).map((r): SavedEntry => ({
      key: `r:${r.id}`,
      source: 'restaurants',
      listId: null,
      listName: 'My Restaurants',
      listIcon: '🍽️',
      presetKey: 'restaurants',
      name: r.name,
      address: r.address,
      latitude: r.latitude,
      longitude: r.longitude,
      appleId: r.apple_place_id,
      status: r.status === 'went_to' ? 'Been There' : r.status === 'to_go' ? 'To Go' : null,
      rating: r.rating != null ? { value: Number(r.rating), outOf: 10 } : null,
      placeKinds: classifyPlace({ name: r.name, venueCategory: r.category }).categories,
    })),
    ...(itemsRes.data ?? []).map((i): SavedEntry => {
      const list = listById.get(i.list_id);
      return {
        key: `i:${i.id}`,
        source: 'list',
        listId: i.list_id,
        listName: list?.name ?? '',
        listIcon: list?.icon || '📋',
        presetKey: presetForIcon(list?.icon)?.key ?? null,
        name: i.name,
        address: i.address,
        latitude: i.latitude,
        longitude: i.longitude,
        appleId: i.apple_place_id,
        status: (i.status_id && statusName.get(i.status_id)) || null,
        rating: i.rating != null ? { value: Number(i.rating), outOf: list?.rating_mode === 'stars_5' ? 5 : 10 } : null,
        placeKinds: [],
      };
    }),
  ];

  // Places saved from Apple Maps keep only the Apple ID; look up a pin for those (batched, cached).
  const needsPin = entries.filter((e) => e.appleId && (e.latitude == null || e.longitude == null));
  if (needsPin.length) {
    try {
      const filled = await withApplePlaceDetails(
        needsPin.map((e) => ({ apple_place_id: e.appleId, address: e.address, latitude: e.latitude, longitude: e.longitude })),
      );
      needsPin.forEach((e, n) => Object.assign(e, { address: filled[n].address, latitude: filled[n].latitude, longitude: filled[n].longitude }));
    } catch {
      /* the entries still show in lists, just without a pin */
    }
  }
  return entries;
}

/** Which of the person's saved entries belong under an Explore chip. */
export function savedForFilter(entries: SavedEntry[], filterId: string): SavedEntry[] {
  if (filterId === 'all') return entries.filter((e) => e.latitude != null && e.longitude != null);
  return entries.filter((e) => {
    if (e.source === 'restaurants') {
      // My Restaurants holds cafés and bars too; the place's own kind decides.
      if (filterId === 'coffee_shops') return e.placeKinds.includes('coffee');
      if (filterId === 'bars_nightlife') return e.placeKinds.includes('drinks');
      if (filterId === 'restaurants') return e.placeKinds.includes('food') || (!e.placeKinds.includes('coffee') && !e.placeKinds.includes('drinks'));
      return false;
    }
    return e.presetKey === filterId;
  });
}
