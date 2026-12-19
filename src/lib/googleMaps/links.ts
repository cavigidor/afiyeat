// CP27: Google Maps links, only in Google's documented "Maps URLs" formats
// (https://developers.google.com/maps/documentation/urls/get-started). Building a link calls no API and
// needs no key; opening one is the person's own action in Google Maps.
//
// A Google Place ID is taken only from a documented single-place search link (query_place_id). It is never
// derived, guessed or confused with an Apple Place ID (apple_place_id is never read here). Other Google Maps
// links (a Takeout "saved" link, a short share link) are kept as the person's own link and can be opened as
// they are, but carry no Place ID. Hosts are checked against Google's own domains, exactly.

export const SHORTLIST_MAX = 20;
export const URL_MAX = 2048;

/** A plausible Google Place ID: opaque letters, digits, "_" and "-" (Google documents no fixed length). */
const PLACE_ID = /^[A-Za-z0-9_-]{16,512}$/;
/** Apple Place IDs look like "I63802885C8189B2B": never accepted as Google's. */
const APPLE_ID = /^I[0-9A-F]{16}$/;

export const isGooglePlaceId = (v: unknown): v is string => typeof v === 'string' && PLACE_ID.test(v) && !APPLE_ID.test(v);

/**
 * Google's own country and regional domains, from Google's published list (https://www.google.com/supported_domains).
 * Only these, exactly, with "www." or "maps." in front, are accepted. Lookalikes ("google.com.evil.example",
 * "google-maps.com", "maps.google.co.evil") are not.
 */
const GOOGLE_DOMAINS = new Set(`google.com google.ad google.ae google.com.af google.com.ag google.al google.am google.co.ao
google.com.ar google.as google.at google.com.au google.az google.ba google.com.bd google.be google.bf google.bg google.com.bh
google.bi google.bj google.com.bn google.com.bo google.com.br google.bs google.bt google.co.bw google.by google.com.bz
google.ca google.cd google.cf google.cg google.ch google.ci google.co.ck google.cl google.cm google.cn google.com.co
google.co.cr google.com.cu google.cv google.com.cy google.cz google.de google.dj google.dk google.dm google.com.do google.dz
google.com.ec google.ee google.com.eg google.es google.com.et google.fi google.com.fj google.fm google.fr google.ga
google.ge google.gg google.com.gh google.com.gi google.gl google.gm google.gr google.com.gt google.gy google.com.hk
google.hn google.hr google.ht google.hu google.co.id google.ie google.co.il google.im google.co.in google.iq google.is
google.it google.je google.com.jm google.jo google.co.jp google.co.ke google.com.kh google.ki google.kg google.co.kr
google.com.kw google.kz google.la google.com.lb google.li google.lk google.co.ls google.lt google.lu google.lv google.com.ly
google.co.ma google.md google.me google.mg google.mk google.ml google.com.mm google.mn google.com.mt google.mu google.mv
google.mw google.com.mx google.com.my google.co.mz google.com.na google.com.ng google.com.ni google.ne google.nl google.no
google.com.np google.nr google.nu google.co.nz google.com.om google.com.pa google.com.pe google.com.pg google.com.ph
google.com.pk google.pl google.pn google.com.pr google.ps google.pt google.com.py google.com.qa google.ro google.ru
google.rw google.com.sa google.com.sb google.sc google.se google.com.sg google.sh google.si google.sk google.com.sl
google.sn google.so google.sm google.sr google.st google.com.sv google.td google.tg google.co.th google.com.tj google.tl
google.tm google.tn google.to google.com.tr google.tt google.com.tw google.co.tz google.com.ua google.co.ug google.co.uk
google.com.uy google.co.uz google.com.vc google.co.ve google.co.vi google.com.vn google.vu google.ws google.rs google.co.za
google.co.zm google.co.zw google.cat`.split(/\s+/));

/** "www.google.de" -> "google.de"; null for any host that isn't exactly a Google domain, www. or maps. on it. */
function googleDomain(host: string): { domain: string; sub: '' | 'www' | 'maps' } | null {
  const h = host.toLowerCase();
  const m = /^(?:(www|maps)\.)?(google\.[a-z.]+)$/.exec(h);
  if (!m || !GOOGLE_DOMAINS.has(m[2])) return null;
  return { domain: m[2], sub: (m[1] ?? '') as '' | 'www' | 'maps' };
}

function parse(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > URL_MAX) return null;
  const text = raw.trim();
  // Only absolute http(s) URLs, written out in full; nothing hidden in credentials or an unusual port.
  if (!/^https?:\/\//i.test(text) || /[\s\\]/.test(text)) return null;
  // The host as written: no "user@", no ":port" (even the default one).
  const authority = /^https?:\/\/([^/?#]*)/i.exec(text)?.[1] ?? '';
  if (/[@:]/.test(authority)) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password || u.port) return null;
    return u;
  } catch {
    return null;
  }
}

export type GoogleLinkKind = 'maps' | 'short' | 'other' | 'invalid';

/** A Google Maps page: /maps or /maps/... on a Google domain, or the root of maps.google.<domain> ("?cid=" links). */
function isMapsPage(u: URL): boolean {
  const g = googleDomain(u.hostname);
  if (!g) return false;
  if (u.pathname === '/maps' || u.pathname.startsWith('/maps/')) return true;
  return g.sub === 'maps' && u.pathname === '/';
}

/** A Google short share link for Maps: maps.app.goo.gl/<id>, or the older goo.gl/maps/<id>. */
function isShortMapsLink(u: URL): boolean {
  const h = u.hostname.toLowerCase();
  if (h === 'maps.app.goo.gl') return /^\/[A-Za-z0-9_-]{1,64}$/.test(u.pathname);
  if (h === 'goo.gl') return /^\/maps\/[A-Za-z0-9_-]{1,64}$/.test(u.pathname);
  return false;
}

/** What a link is: a Google Maps link, a Google short share link for Maps, another link, or not a link. */
export function googleLinkKind(raw: unknown): GoogleLinkKind {
  const u = parse(raw);
  if (!u) return 'invalid';
  if (isShortMapsLink(u)) return 'short';
  if (isMapsPage(u)) return 'maps';
  return 'other';
}

/** A link that may be opened as is: a Google Maps link on Google's own hosts only, always over https. */
export function safeGoogleMapsLink(raw: unknown): string | null {
  const kind = googleLinkKind(raw);
  if (kind !== 'maps' && kind !== 'short') return null;
  const u = parse(raw)!;
  u.protocol = 'https:';
  u.hash = '';
  return u.toString();
}

/** A documented Maps URLs search link: https://www.google.com/maps/search/?api=1&... */
function documentedSearch(raw: unknown): URL | null {
  const u = parse(raw);
  if (!u || !isMapsPage(u) || !/^\/maps\/search\/?$/.test(u.pathname) || u.searchParams.get('api') !== '1') return null;
  return u;
}

/**
 * The Google Place ID of the one place a documented search link names (query_place_id), or null. Directions
 * (origin and destination), shortlists and other multi-place links never name a single verified place, and
 * nothing is derived from undocumented URL shapes (/maps/place/..., ?cid=, data=...) or Apple Place IDs.
 */
export function placeIdFromMapsUrl(raw: unknown): string | null {
  const u = documentedSearch(raw);
  if (!u || u.searchParams.getAll('query_place_id').length !== 1) return null;
  const v = u.searchParams.get('query_place_id');
  return isGooglePlaceId(v) ? v : null;
}

/** The place name a documented search link names (its `query`), unless the query is just coordinates. */
export function nameFromMapsUrl(raw: unknown): string | null {
  const u = documentedSearch(raw);
  if (!u) return null;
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
