// CP27: Google Maps links, only in Google's documented "Maps URLs" formats
// (https://developers.google.com/maps/documentation/urls/get-started). Building a link calls no API and
// needs no key; opening one is the person's own action in Google Maps.
//
// Google Place IDs are taken only from documented Maps URLs parameters (query_place_id, destination_place_id,
// origin_place_id, a shortlist's place_ids). They are never derived, guessed or confused with Apple Place IDs
// (apple_place_id is never read here). Other Google links (a Takeout "saved" link, a short share link) are kept
// as the person's own link and can be opened as they are, but carry no Place ID.

export const SHORTLIST_MAX = 20;
export const URL_MAX = 2048;

/** A plausible Google Place ID: opaque letters, digits, "_" and "-" (Google documents no fixed length). */
const PLACE_ID = /^[A-Za-z0-9_-]{16,512}$/;
/** Apple Place IDs look like "I63802885C8189B2B": never accepted as Google's. */
const APPLE_ID = /^I[0-9A-F]{16}$/;

export const isGooglePlaceId = (v: unknown): v is string => typeof v === 'string' && PLACE_ID.test(v) && !APPLE_ID.test(v);

const GOOGLE_HOST = /^(?:www\.|maps\.)?google\.[a-z.]{2,6}$/i;
const SHORT_HOST = /^(?:maps\.app\.goo\.gl|goo\.gl)$/i;

function parse(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > URL_MAX) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

export type GoogleLinkKind = 'maps' | 'short' | 'other' | 'invalid';

/** What a link is: a Google Maps link, a Google short share link, another Google/website link, or not a link. */
export function googleLinkKind(raw: unknown): GoogleLinkKind {
  const u = parse(raw);
  if (!u) return 'invalid';
  if (SHORT_HOST.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'))) return 'short';
  if (GOOGLE_HOST.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'))) return 'maps';
  return 'other';
}

/** A link that may be opened as is: http(s) on Google's own hosts only (never another site from an import). */
export function safeGoogleMapsLink(raw: unknown): string | null {
  const kind = googleLinkKind(raw);
  if (kind !== 'maps' && kind !== 'short') return null;
  const u = parse(raw)!;
  u.protocol = 'https:';
  return u.toString();
}

/** The Google Place ID a documented Maps URL carries, or null. One ID only (a shortlist of one). */
export function placeIdFromMapsUrl(raw: unknown): string | null {
  const u = parse(raw);
  if (!u || googleLinkKind(raw) !== 'maps' || u.searchParams.get('api') !== '1') return null;
  for (const p of ['query_place_id', 'destination_place_id', 'origin_place_id']) {
    const v = u.searchParams.get(p);
    if (isGooglePlaceId(v)) return v;
  }
  const ids = (u.searchParams.get('place_ids') ?? '').split(',').filter(Boolean);
  return u.searchParams.get('map_action') === 'shortlist' && ids.length === 1 && isGooglePlaceId(ids[0]) ? ids[0] : null;
}

/** The place name a documented search URL names (its `query`), unless the query is just coordinates. */
export function nameFromMapsUrl(raw: unknown): string | null {
  const u = parse(raw);
  if (!u || googleLinkKind(raw) !== 'maps' || u.searchParams.get('api') !== '1') return null;
  const q = (u.searchParams.get('query') ?? '').trim();
  if (!q || /^-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?$/.test(q)) return null;
  return q.slice(0, 200);
}

/**
 * A documented search link for a place without a Google Place ID: "name, address" (Google's recommended
 * form). Google decides what it matches; the person checks it in Google Maps.
 */
export function searchLink(name: string, address?: string | null, placeId?: string | null): string {
  const query = [name, address].map((s) => (s ?? '').trim()).filter(Boolean).join(', ').slice(0, 300);
  const params = new URLSearchParams({ api: '1', query });
  if (isGooglePlaceId(placeId)) params.set('query_place_id', placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

/** A documented shortlist link for up to 20 genuine Google Place IDs. */
export function shortlistLink(placeIds: string[]): string {
  if (!placeIds.length || placeIds.length > SHORTLIST_MAX || !placeIds.every(isGooglePlaceId)) throw new Error('A shortlist takes 1 to 20 Google Place IDs.');
  return `https://www.google.com/maps/@?api=1&map_action=shortlist&place_ids=${placeIds.map(encodeURIComponent).join('%2C')}`;
}

/**
 * Splits Place IDs into shortlists of at most 20, each link within Google's 2,048-character limit, in order.
 */
export function shortlistBatches(placeIds: string[]): { placeIds: string[]; url: string }[] {
  const out: { placeIds: string[]; url: string }[] = [];
  let current: string[] = [];
  const push = () => { if (current.length) out.push({ placeIds: current, url: shortlistLink(current) }); current = []; };
  for (const id of placeIds) {
    if (current.length === SHORTLIST_MAX || shortlistLink([...current, id]).length > URL_MAX) push();
    current.push(id);
  }
  push();
  return out;
}
