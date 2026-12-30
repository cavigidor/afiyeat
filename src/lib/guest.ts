// CP17: browsing without an account.
//
// Everything a guest sees comes from the public.guest_* database functions (db/proposals/
// guest_browsing.sql), never from the app's ordinary tables: approved Afiyeat Picks collections,
// profiles whose owner allowed it, and the lists they chose. Guest data is cached under its own
// query keys (['guest', ...]); AccountBoundary drops the whole cache whenever the account changes.
//
// Until the proposal is applied, the functions don't exist: every reader then reports
// `unavailable`, and the screens say browsing without an account isn't available yet.
import { supabase } from '@/integrations/supabase/client';
import type { CollectionCover } from '@/lib/officialCollections';
import { isSafeInternalPath, setReturnTo } from '@/lib/passport';

export const GUEST_HOME = '/picks';
export const GUEST_PAGE_SIZE = 20;

export interface GuestCollectionSummary {
  list_id: string;
  title: string;
  description: string;
  preset_key: string;
  city: string | null;
  cover: CollectionCover;
  item_count: number;
}
export interface GuestCollectionItem { id: string; name: string; note: string | null }
export interface GuestCollection extends GuestCollectionSummary {
  source_label: string;
  items: GuestCollectionItem[];
}
export interface GuestPerson {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_emoji: string | null;
  avatar_color: string | null;
}
export interface GuestListSummary {
  list_id: string;
  name: string;
  preset_key: string;
  icon: string;
  color: string | null;
  item_count: number;
}
export interface GuestProfile extends GuestPerson {
  list_count: number;
  lists: GuestListSummary[];
}
export interface GuestListItem { name: string; categories: string[] }
export interface GuestList extends GuestListSummary {
  user_id: string;
  owner: GuestPerson;
  items: GuestListItem[];
}

/** A reader the server doesn't have yet (proposal not applied). */
export class GuestUnavailableError extends Error {
  constructor() {
    super('Browsing without an account isn’t available yet.');
    this.name = 'GuestUnavailableError';
  }
}

type RpcError = { code?: string; message?: string } | null;
const isMissingFunction = (error: RpcError) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(error.message ?? ''));

// Not in the generated Supabase types until the proposal is applied.
const rpc = (fn: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError }>)(fn, args);

async function read<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) {
    if (isMissingFunction(error)) throw new GuestUnavailableError();
    throw new Error(error.message ?? 'Couldn’t load this. Try again.');
  }
  return data as T;
}

export const guestKeys = {
  all: ['guest'] as const,
  collections: (preset: string | null, limit: number = GUEST_PAGE_SIZE) => ['guest', 'collections', preset ?? 'all', limit] as const,
  collectionPresets: ['guest', 'collection-presets'] as const,
  collection: (id: string, limit: number) => ['guest', 'collection', id, limit] as const,
  search: (q: string, limit: number) => ['guest', 'people', q, limit] as const,
  profile: (userId: string, limit: number) => ['guest', 'profile', userId, limit] as const,
  list: (userId: string, listId: string, limit: number) => ['guest', 'list', userId, listId, limit] as const,
};

/** One page of approved collections, filtered by preset on the server (CP17.1: never filter a capped page locally). */
export const fetchGuestCollections = (preset: string | null = null, limit = GUEST_PAGE_SIZE, offset = 0) =>
  read<GuestCollectionSummary[] | null>('guest_collections', { p_preset: preset, p_limit: limit, p_offset: offset }).then((r) => r ?? []);
export interface GuestCollectionPreset { preset_key: string; collection_count: number }
/** Every preset with at least one approved collection, so the filter chips never depend on a loaded page. */
export const fetchGuestCollectionPresets = () =>
  read<GuestCollectionPreset[] | null>('guest_collection_presets', {}).then((r) => r ?? []);
export const fetchGuestCollection = (listId: string, limit = GUEST_PAGE_SIZE, offset = 0) =>
  read<GuestCollection | null>('guest_collection', { p_list_id: listId, p_limit: limit, p_offset: offset });
export const searchGuestPeople = (query: string, limit = GUEST_PAGE_SIZE, offset = 0) =>
  read<GuestPerson[] | null>('guest_search_profiles', { p_query: query, p_limit: limit, p_offset: offset }).then((r) => r ?? []);
export const fetchGuestProfile = (userId: string, limit = GUEST_PAGE_SIZE, offset = 0) =>
  read<GuestProfile | null>('guest_profile', { p_user_id: userId, p_limit: limit, p_offset: offset });
export const fetchGuestList = (userId: string, listId: string, limit = GUEST_PAGE_SIZE, offset = 0) =>
  read<GuestList | null>('guest_list', { p_user_id: userId, p_list_id: listId, p_limit: limit, p_offset: offset });

/** A search is sent only with 2-50 characters (the server returns nothing otherwise). */
export const guestSearchQuery = (raw: string) => {
  const q = raw.trim();
  return q.length >= 2 && q.length <= 50 ? q : null;
};

export const personName = (p: Pick<GuestPerson, 'display_name' | 'username'>) => p.display_name?.trim() || `@${p.username}`;

// ---------------------------------------------------------------------
// Owner switches and admin approval (signed in)
// ---------------------------------------------------------------------
export interface MyGuestVisibility { profile: boolean; lists: string[] }

/** null when the server doesn't have guest browsing yet (the settings are then hidden). */
export async function fetchMyGuestVisibility(): Promise<MyGuestVisibility | null> {
  try {
    return (await read<MyGuestVisibility | null>('my_guest_visibility', {})) ?? { profile: false, lists: [] };
  } catch (e) {
    if (e instanceof GuestUnavailableError) return null;
    throw e;
  }
}

const settingError = (error: RpcError) => {
  const m = error?.message ?? '';
  if (/list_not_on_profile/.test(m)) return 'Only lists shown on your profile can be opened to people without an account.';
  if (/not_a_preset_list/.test(m)) return 'This kind of list can’t be shown to people without an account.';
  if (/official_collection/.test(m)) return 'Afiyeat Picks collections are approved separately.';
  if (/not_your_list|not_authorized/.test(m)) return 'You can only change your own lists.';
  if (isMissingFunction(error)) return 'This setting isn’t available yet.';
  return 'Couldn’t change this. Nothing was changed.';
};

export async function setGuestProfileVisibility(allow: boolean): Promise<string | null> {
  const { error } = await rpc('set_my_guest_profile_visibility', { p_allow: allow });
  return error ? settingError(error) : null;
}
export async function setGuestListVisibility(listId: string, allow: boolean): Promise<string | null> {
  const { error } = await rpc('set_my_guest_list_visibility', { p_list_id: listId, p_allow: allow });
  return error ? settingError(error) : null;
}
/** Admin: is this collection approved for guests? null when not yours or not available. */
export async function fetchCollectionGuestVisibility(listId: string): Promise<boolean | null> {
  const { data, error } = await rpc('official_collection_guest_visibility', { p_list_id: listId });
  return error ? null : ((data as boolean | null) ?? null);
}
export async function setCollectionGuestVisibility(listId: string, visible: boolean): Promise<string | null> {
  const { error } = await rpc('set_official_collection_guest_visibility', { p_list_id: listId, p_visible: visible });
  if (!error) return null;
  if (/not_authorized/.test(error.message ?? '')) return 'Only Afiyeat admins can do this.';
  if (/not_found/.test(error.message ?? '')) return 'Only the collection’s editor can change this.';
  return settingError(error);
}

export const GUEST_PROFILE_SETTING = 'Allow people without an account to view my public profile';
export const GUEST_PRIVACY_NOTE =
  'Anyone on the internet can see your name, avatar and the lists you choose, without signing in. ' +
  'Someone you’ve blocked can’t be recognised while they’re signed out.';

// ---------------------------------------------------------------------
// What a guest was doing when they were asked to sign in
// ---------------------------------------------------------------------
// Kept on this device for 30 minutes, then forgotten. Only an internal path is ever stored. Signing in
// returns to `returnTo`; a pending Save reopens Quick Save there (after the collection is re-read with
// the account) and is never saved automatically. Follow and the others just return to the page.
export type GuestIntent =
  | { kind: 'save'; returnTo: string; collectionId: string; itemId: string; at: number }
  | { kind: 'follow' | 'create_list' | 'account'; returnTo: string; at: number };
/** An intent before it is stamped (distributes over the union so save keeps its ids). */
export type NewGuestIntent = GuestIntent extends infer T ? (T extends GuestIntent ? Omit<T, 'at'> : never) : never;

const INTENT_KEY = 'afiyeat.guest_intent';
export const GUEST_INTENT_TTL_MS = 30 * 60 * 1000;

export function rememberGuestIntent(intent: NewGuestIntent): void {
  if (!isSafeInternalPath(intent.returnTo)) return;
  setReturnTo(intent.returnTo);
  try {
    localStorage.setItem(INTENT_KEY, JSON.stringify({ ...intent, at: Date.now() }));
  } catch {
    /* not worth failing over */
  }
}

export function readGuestIntent(now = Date.now()): GuestIntent | null {
  try {
    const raw = localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as GuestIntent;
    const valid = v && typeof v === 'object' && isSafeInternalPath(v.returnTo) && typeof v.at === 'number' &&
      now - v.at <= GUEST_INTENT_TTL_MS && now >= v.at &&
      (v.kind === 'save' ? typeof v.collectionId === 'string' && typeof v.itemId === 'string' : ['follow', 'create_list', 'account'].includes(v.kind));
    if (!valid) {
      localStorage.removeItem(INTENT_KEY);
      return null;
    }
    return v;
  } catch {
    clearGuestIntent();
    return null;
  }
}

export function clearGuestIntent(): void {
  try {
    localStorage.removeItem(INTENT_KEY);
  } catch {
    /* nothing to clean up */
  }
}
