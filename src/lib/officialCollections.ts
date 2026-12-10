// Afiyeat Picks (CP11): official collections curated by Afiyeat.
//
// An official collection is an ordinary list curated by an Afiyeat admin with the normal list editor,
// plus an editorial designation that only the server can grant (db/proposals/official_collections.sql).
// The app reads published collections through two functions and never sees who curated them, nor any
// rating, status, visit date, price or photo of the curator's: only names, editorial notes and Apple
// Place IDs (Apple details are looked up on demand and shown with an Apple map).
//
// Until that proposal is applied the functions don't exist, and every reader here quietly returns
// nothing, so the app shows no Picks rather than an error.
import { supabase } from '@/integrations/supabase/client';
import { presetByKey, type QuickSaveItem } from '@/lib/quickSave';

export type CollectionStatus = 'draft' | 'published';
export type CollectionCover = 'classic' | 'sunrise' | 'evening' | 'garden' | 'ink';

export interface OfficialCollectionSummary {
  list_id: string;
  title: string;
  description: string;
  preset_key: string;
  city: string | null;
  cover: CollectionCover;
  item_count: number;
  status: CollectionStatus;
}

export interface OfficialCollectionItem {
  id: string;
  name: string;
  /** The editorial note written for this collection. */
  note: string | null;
  apple_place_id: string | null;
  /** Only a location the editor typed (items without an Apple ID). */
  address: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface OfficialCollection extends Omit<OfficialCollectionSummary, 'item_count'> {
  items: OfficialCollectionItem[];
}

export const OFFICIAL_NAME = 'Afiyeat Picks';
export const OFFICIAL_LABEL = 'Official Afiyeat';
export const OFFICIAL_BLURB = 'Collections chosen by the Afiyeat team to help you find something new. Save anything you like to your own lists.';

/** Collection cover designs: Afiyeat colours, no imagery from anyone else. */
export const COVERS: Record<CollectionCover, { label: string; className: string }> = {
  classic: { label: 'Classic', className: 'bg-gradient-to-br from-[#D2452B] to-[#8E2A17] text-white' },
  sunrise: { label: 'Sunrise', className: 'bg-gradient-to-br from-[#F2A65A] to-[#D2452B] text-white' },
  evening: { label: 'Evening', className: 'bg-gradient-to-br from-[#3E2A5C] to-[#7B4FA0] text-white' },
  garden: { label: 'Garden', className: 'bg-gradient-to-br from-[#2E7D5B] to-[#00897B] text-white' },
  ink: { label: 'Ink', className: 'bg-gradient-to-br from-[#263238] to-[#455A64] text-white' },
};
export const coverOf = (c: string | null | undefined) => COVERS[(c as CollectionCover) in COVERS ? (c as CollectionCover) : 'classic'];

export const officialKeys = {
  all: ['official-collections'] as const,
  list: (preset: string | null) => ['official-collections', 'list', preset ?? 'all'] as const,
  detail: (id: string) => ['official-collections', 'detail', id] as const,
};

const isMissingFunction = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(error.message ?? ''));

// The functions aren't in the generated Supabase types until the proposal is applied.
const rpc = (fn: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>)(fn, args);

/** Published collections (admins also get their drafts), optionally for one preset. */
export async function fetchOfficialCollections(preset: string | null = null): Promise<OfficialCollectionSummary[]> {
  const { data, error } = await rpc('get_official_collections', { p_preset: preset });
  if (error) {
    if (isMissingFunction(error)) return [];
    throw new Error(error.message ?? "Couldn't load Afiyeat Picks.");
  }
  return ((data as OfficialCollectionSummary[] | null) ?? []).filter((c) => !!presetByKey(c.preset_key));
}

/** One collection, or null when it isn't published (or doesn't exist). */
export async function fetchOfficialCollection(listId: string): Promise<OfficialCollection | null> {
  const { data, error } = await rpc('get_official_collection', { p_list_id: listId });
  if (error) {
    if (isMissingFunction(error)) return null;
    throw new Error(error.message ?? "Couldn't load this collection.");
  }
  return (data as OfficialCollection | null) ?? null;
}

/** What Universal Quick Save gets: the name and Apple ID only - never ratings or experience data. */
export function quickSaveItemFrom(item: OfficialCollectionItem, presetKey: string): QuickSaveItem {
  return {
    name: item.name,
    appleId: item.apple_place_id,
    address: item.apple_place_id ? null : item.address,
    latitude: item.apple_place_id ? null : item.latitude,
    longitude: item.apple_place_id ? null : item.longitude,
    category: null,
    presetKey,
  };
}

/** Presets that have at least one collection, in the order given. */
export function presetsWithCollections(collections: OfficialCollectionSummary[]): string[] {
  return Array.from(new Set(collections.map((c) => c.preset_key)));
}

// ---------------------------------------------------------------------
// Admin (the server refuses anyone without the admin role)
// ---------------------------------------------------------------------
export async function isAfiyeatAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_role', { check_role: 'admin' });
  return !error && data === true;
}

export interface CollectionDraft {
  title: string;
  description: string;
  presetKey: string;
  city: string | null;
  cover: CollectionCover;
  sortOrder: number;
}

const adminError = (error: { message?: string }) => {
  const m = error.message ?? '';
  if (/not_authorized/.test(m)) return 'Only Afiyeat admins can do this.';
  if (/not_your_list/.test(m)) return 'Only a list you own can be an official collection.';
  if (/empty_collection/.test(m)) return 'Add at least one item before publishing.';
  if (/check constraint/i.test(m)) return 'Check the title (up to 80 characters) and description (up to 400).';
  return "Couldn't save. Try again.";
};

export async function saveOfficialCollection(listId: string, d: CollectionDraft): Promise<string | null> {
  const { error } = await rpc('save_official_collection', {
    p_list_id: listId, p_title: d.title, p_description: d.description, p_preset_key: d.presetKey,
    p_city: d.city, p_cover: d.cover, p_sort_order: d.sortOrder,
  });
  return error ? adminError(error) : null;
}

export async function setOfficialCollectionStatus(listId: string, status: CollectionStatus): Promise<string | null> {
  const { error } = await rpc('set_official_collection_status', { p_list_id: listId, p_status: status });
  return error ? adminError(error) : null;
}

export async function removeOfficialCollection(listId: string): Promise<string | null> {
  const { error } = await rpc('remove_official_collection', { p_list_id: listId });
  return error ? adminError(error) : null;
}

/**
 * CP15: an official list stays private (database trigger official_list_stays_private). When a visibility
 * change is refused for that reason, say why instead of a generic failure.
 */
export function officialPrivacyMessage(error: { message?: string } | null | undefined): string | null {
  return error && /stays private/i.test(error.message ?? '')
    ? `This list is an ${OFFICIAL_NAME} collection, so it stays private. Remove the official designation first.`
    : null;
}
