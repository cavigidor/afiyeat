// Explore's map items (CP3) and the small helpers the preview and the lists share.
import type { SavedEntry } from '@/lib/mySaved';
import type { DiscoveryPlace } from '@/lib/discovery';

/** One pin on Explore's map, whatever it came from. */
export interface ExploreMapItem {
  id: string;
  name: string;
  /** Apple POI category name ("Cafe") or a saved category; shown in words. */
  category: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  appleId: string | null;
  /** From Apple Maps (the area search). */
  fromApple: boolean;
  /** Afiyeat community data for this place: visits and ratings people chose to share. */
  community: DiscoveryPlace | null;
  /** Where the viewer saved it themselves. */
  saved: SavedEntry[];
}

const CATEGORY_WORDS: Record<string, string> = {
  Cafe: 'Café', NationalPark: 'National park', NationalMonument: 'National monument', AmusementPark: 'Amusement park',
  FoodMarket: 'Food market',
};

export function categoryWords(category: string | null): string | null {
  if (!category) return null;
  return CATEGORY_WORDS[category] ?? category.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());
}

export function savedPath(e: SavedEntry): string {
  return e.listId ? `/my-lists/${e.listId}` : '/my-list';
}

