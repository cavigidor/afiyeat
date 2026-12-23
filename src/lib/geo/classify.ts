// CP26: reading a saved geographic value, and suggesting one for an item that has none.
//
// Accuracy over coverage. A suggestion is made only from words that name a place outright (a place name,
// a cuisine adjective, a known wine appellation or estate, a coffee origin) in the item's own name and
// permitted details - never from grape varieties, generic product types, a roaster, a restaurant's
// address or the person's location. Two different answers mean no answer. A suggestion is only ever
// offered: the person accepts, changes or dismisses it, and a value they chose is never replaced.
import { fold, type GeoCatalog, type GeoPlace } from './catalog';
import { GROUPS, REGIONAL_CUISINES, TRAVEL_AREAS, WINE_NAMES } from './curated';

/**
 * The kinds of geography Afiyeat records, and the item field each one lives in. CP26.2: Travel is where you
 * went (a visit); the others say where something comes from (an origin) - a cuisine, a coffee's growing
 * region, a wine region, and where a beer or spirit was made ('product'). Visits and origins are never
 * counted together.
 */
export type GeoField = 'cuisine' | 'coffee' | 'wine' | 'travel' | 'product';

export const GEO_FIELD_BY_KEY: Record<string, GeoField> = { c_cuisine: 'cuisine', c_origin: 'coffee', c_region: 'wine', c_country: 'travel', c_made_in: 'product' };

/** CP26.2: a visit (where you went) or an origin (where it comes from). */
export const GEO_FIELD_KIND: Record<GeoField, 'visit' | 'origin'> = { travel: 'visit', cuisine: 'origin', coffee: 'origin', wine: 'origin', product: 'origin' };
export const GEO_KEY_BY_PRESET: Record<string, string> = { restaurants: 'c_cuisine', coffee_beans: 'c_origin', wines: 'c_region', travel: 'c_country' };

/** Country cuisines and demonyms ("Italian" -> Italy), as achievements/normalize.ts reads Cuisine. */
const DEMONYMS: Record<string, string> = {
  afghan: 'Afghanistan', albanian: 'Albania', algerian: 'Algeria', american: 'United States', argentine: 'Argentina', argentinian: 'Argentina',
  armenian: 'Armenia', australian: 'Australia', austrian: 'Austria', azerbaijani: 'Azerbaijan', bangladeshi: 'Bangladesh', belgian: 'Belgium',
  bolivian: 'Bolivia', bosnian: 'Bosnia and Herzegovina', brazilian: 'Brazil', british: 'United Kingdom', english: 'United Kingdom',
  bulgarian: 'Bulgaria', burmese: 'Myanmar', burundian: 'Burundi', cambodian: 'Cambodia', khmer: 'Cambodia', canadian: 'Canada', chilean: 'Chile',
  chinese: 'China', colombian: 'Colombia', 'costa rican': 'Costa Rica', croatian: 'Croatia', cuban: 'Cuba', czech: 'Czechia', danish: 'Denmark',
  dominican: 'Dominican Republic', dutch: 'Netherlands', ecuadorian: 'Ecuador', egyptian: 'Egypt', eritrean: 'Eritrea', ethiopian: 'Ethiopia',
  filipino: 'Philippines', finnish: 'Finland', french: 'France', georgian: 'Georgia', german: 'Germany', ghanaian: 'Ghana', greek: 'Greece',
  guatemalan: 'Guatemala', haitian: 'Haiti', honduran: 'Honduras', hungarian: 'Hungary', icelandic: 'Iceland', indian: 'India',
  indonesian: 'Indonesia', iranian: 'Iran', persian: 'Iran', iraqi: 'Iraq', irish: 'Ireland', israeli: 'Israel', italian: 'Italy',
  jamaican: 'Jamaica', japanese: 'Japan', jordanian: 'Jordan', kenyan: 'Kenya', korean: 'South Korea', laotian: 'Laos', lao: 'Laos',
  lebanese: 'Lebanon', lithuanian: 'Lithuania', malaysian: 'Malaysia', maltese: 'Malta', mexican: 'Mexico', mongolian: 'Mongolia',
  moroccan: 'Morocco', nepalese: 'Nepal', nepali: 'Nepal', nicaraguan: 'Nicaragua', nigerian: 'Nigeria', norwegian: 'Norway',
  pakistani: 'Pakistan', palestinian: 'Palestine', panamanian: 'Panama', peruvian: 'Peru', polish: 'Poland', portuguese: 'Portugal',
  romanian: 'Romania', russian: 'Russia', rwandan: 'Rwanda', salvadoran: 'El Salvador', 'saudi arabian': 'Saudi Arabia', senegalese: 'Senegal',
  serbian: 'Serbia', singaporean: 'Singapore', slovak: 'Slovakia', slovenian: 'Slovenia', somali: 'Somalia', 'south african': 'South Africa',
  spanish: 'Spain', 'sri lankan': 'Sri Lanka', sudanese: 'Sudan', swedish: 'Sweden', swiss: 'Switzerland', syrian: 'Syria', taiwanese: 'Taiwan',
  tanzanian: 'Tanzania', thai: 'Thailand', trinidadian: 'Trinidad and Tobago', tunisian: 'Tunisia', turkish: 'Türkiye', ugandan: 'Uganda',
  ukrainian: 'Ukraine', uruguayan: 'Uruguay', uzbek: 'Uzbekistan', venezuelan: 'Venezuela', vietnamese: 'Vietnam', yemeni: 'Yemen',
  zambian: 'Zambia', zimbabwean: 'Zimbabwe',
};

/** Words too generic in a restaurant's or product's name to say where its food or origin is from. */
const NOT_FROM_NAMES = new Set(['american', 'english', 'british', 'continental', 'international']);

/** Values that are about a style or mix, not a place: they are never read as one. */
const NOT_A_PLACE = /\b(asian|pan asian|european|fusion|latin|latino|international|global|world|eclectic|contemporary|modern|new american|blend|various|multiple|mixed|house)\b/;

/** Country names too short or too common to find inside longer text ("us", "chad", "jordan", "georgia"). */
const NOT_INSIDE = new Set(['us', 'u s', 'uk', 'u k', 'uae', 'png', 'drc', 'dprk', 'prc', 'georgia', 'jordan', 'chad', 'turkey', 'guinea', 'niger', 'congo', 'java', 'cauca', 'india', 'holland']);

const wholeWord = (text: string, term: string) => !!term && ` ${text} `.includes(` ${term} `);

const countryPlace = (cat: GeoCatalog, name: string) => cat.places.find((p) => p.kind === 'country' && p.name === name) ?? null;

/** Coffee-growing subdivisions sold under their own name (no country needed alongside). */
const COFFEE_SUBDIVISIONS = ['adm:CO-HUI', 'adm:CO-NAR', 'adm:CO-CAU', 'adm:CO-TOL', 'adm:CN-YN', 'adm:MX-CHP', 'adm:MX-OAX', 'adm:MX-VER', 'adm:GT-HU', 'adm:TZ-09'];

/** Does `inner` lie within `outer` (same country, or a subdivision within a region)? */
function within(inner: GeoPlace, outer: GeoPlace): boolean {
  if (inner.id === outer.id) return true;
  if (outer.kind === 'country') return inner.country === outer.name;
  if (outer.kind === 'group') return !!inner.country && !!outer.members?.includes(inner.country);
  if (!inner.admin.length || !outer.admin.length) return false;
  return inner.admin.every((a) => outer.admin.includes(a));
}

/** The one most specific place among several that all agree (Yirgacheffe within Ethiopia), else null. */
function mostSpecific(found: GeoPlace[]): GeoPlace | null {
  const unique = [...new Map(found.map((p) => [p.id, p])).values()];
  if (unique.length === 0) return null;
  const leaves = unique.filter((p) => !unique.some((q) => q.id !== p.id && within(q, p)));
  if (leaves.length !== 1) return null;
  const leaf = leaves[0];
  return unique.every((p) => within(leaf, p)) ? leaf : null;
}

/** Adjectives naming a place's food, from most to least specific. */
function cuisineWords(cat: GeoCatalog): [string, GeoPlace][] {
  const out: [string, GeoPlace][] = [];
  for (const [word, id] of Object.entries(REGIONAL_CUISINES)) { const p = cat.byId.get(id); if (p) out.push([fold(word), p]); }
  for (const g of GROUPS) for (const adj of g.adjectives) { const p = cat.byId.get(`group:${g.id}`); if (p) out.push([fold(adj), p]); }
  for (const [word, country] of Object.entries(DEMONYMS)) { const p = countryPlace(cat, country); if (p) out.push([fold(word), p]); }
  return out.sort((a, b) => b[0].length - a[0].length);
}

const memo = new WeakMap<GeoCatalog, { cuisine: [string, GeoPlace][]; wine: [string, GeoPlace][]; travel: [string, GeoPlace][] }>();
function tables(cat: GeoCatalog) {
  let t = memo.get(cat);
  if (!t) {
    const wine = Object.entries(WINE_NAMES).map(([w, id]) => [fold(w), cat.byId.get(id)] as [string, GeoPlace | undefined])
      .filter((x): x is [string, GeoPlace] => !!x[1]);
    for (const p of cat.places) if (p.kind === 'wine') for (const term of p.terms) wine.push([term, p]);
    const travel = Object.entries(TRAVEL_AREAS).map(([w, id]) => [fold(w), cat.byId.get(id)] as [string, GeoPlace | undefined])
      .filter((x): x is [string, GeoPlace] => !!x[1]);
    t = { cuisine: cuisineWords(cat), wine: wine.sort((a, b) => b[0].length - a[0].length), travel: travel.sort((a, b) => b[0].length - a[0].length) };
    memo.set(cat, t);
  }
  return t;
}

/** Every listed phrase found in the text as whole words, longest first, each stretch of text used once. */
function findPhrases(text: string, table: [string, GeoPlace][]): GeoPlace[] {
  let rest = ` ${text} `;
  const out: GeoPlace[] = [];
  for (const [term, place] of table) {
    const needle = ` ${term} `;
    if (rest.includes(needle)) {
      out.push(place);
      rest = rest.split(needle).join(' | ');
    }
  }
  return out;
}

/** A place named exactly by the whole text (a label, a name or another spelling), if only one fits. */
function exactPlace(cat: GeoCatalog, text: string, field?: GeoField): GeoPlace | null {
  const byLabel = cat.byLabel.get(text);
  if (byLabel) return byLabel;
  const candidates = cat.byTerm.get(text) ?? [];
  if (!candidates.length) return null;
  // A country's own name wins (Georgia the country, not the state); then a place's own name over another's alias.
  const country = candidates.find((p) => p.kind === 'country' && p.terms[0] === text);
  if (country) return country;
  const named = candidates.filter((p) => p.terms[0] === text);
  const pool = named.length ? named : candidates;
  if (pool.length === 1) return pool[0];
  const preferred = field === 'wine' ? pool.filter((p) => p.kind === 'wine') : field === 'coffee' ? pool.filter((p) => p.kind === 'coffee') : [];
  if (preferred.length === 1) return preferred[0];
  // Several distinct places share the name (Punjab in India and in Pakistan): say nothing.
  return null;
}

/** CP26 correction: "Somewhere unknown, Italy" names a place in Italy that isn't identified - never Italy itself. */
const UNRESOLVED = Symbol('unresolved subregion');
type Qualified = GeoPlace | typeof UNRESOLVED | null;

/**
 * "Kyoto, Japan", "Napa Valley, United States": a place within the named country. Returns null when the
 * text isn't "something, Country"; UNRESOLVED when it is, but the something can't be identified (or is
 * ambiguous) - the whole country is never substituted for a specific region that wasn't recognised.
 * "Italy, Italy" (the head is the country itself) is the country.
 */
function qualifiedPlace(cat: GeoCatalog, raw: string, field?: GeoField): Qualified {
  const i = raw.lastIndexOf(',');
  if (i <= 0) return null;
  const head = fold(raw.slice(0, i));
  const tail = fold(raw.slice(i + 1));
  if (!head || !tail) return null;
  const country = exactPlace(cat, tail);
  if (!country || country.kind !== 'country') return null;
  if (fold(head) === country.terms[0]) return country;
  const inCountry = (cat.byTerm.get(head) ?? []).filter((p) => p.country === country.name && p.kind !== 'country');
  if (inCountry.length === 1) return inCountry[0];
  const preferred = inCountry.filter((p) => (field === 'wine' ? p.kind === 'wine' : field === 'coffee' ? p.kind === 'coffee' : p.kind === 'region'));
  if (preferred.length === 1) return preferred[0];
  if (inCountry.length) return UNRESOLVED;
  // "Road trip in Tuscany, Italy": a place of that country named inside the first part.
  const inside = [
    ...namedInside(cat, head).filter((p) => p.country === country.name && p.kind !== 'country'),
    ...cat.places.filter((p) => p.kind === 'subdivision' && p.country === country.name && p.terms.some((t) => t.length >= 4 && wholeWord(head, t))),
  ];
  return mostSpecific(inside) ?? UNRESOLVED;
}

/**
 * The place a saved value names, or null when it doesn't clearly name one. Reads labels saved by the
 * selector ("Tuscany, Italy") and the free text people typed before it ("Italian", "Ethiopia Guji",
 * "Kyoto, Japan", "Rioja").
 */
export function resolvePlace(cat: GeoCatalog, value: unknown, field?: GeoField): GeoPlace | null {
  if (typeof value !== 'string') return null;
  const text = fold(value);
  if (!text) return null;
  const exact = exactPlace(cat, text, field);
  if (exact) return exact;
  const qualified = qualifiedPlace(cat, value, field);
  if (qualified === UNRESOLVED) return null; // a specific place that wasn't recognised: unresolved, choose it by hand
  if (qualified) return qualified;
  if (NOT_A_PLACE.test(text) && field !== 'travel') return null;
  if (field === 'cuisine') {
    const core = text.replace(/\b(food|cuisine|restaurant|kitchen|cooking|style)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const direct = exactPlace(cat, core);
    if (direct) return direct;
    // "Italian, Pizza": every part that names a place must agree.
    return mostSpecific(findPhrases(core, tables(cat).cuisine));
  }
  if (field === 'wine') return mostSpecific([...findPhrases(text, tables(cat).wine), ...namedInside(cat, text)]);
  if (field === 'coffee') return mostSpecific(coffeeFound(cat, text));
  if (field === 'travel') return mostSpecific(namedInside(cat, text));
  // CP26.2: where a beer or spirit was made. Only place names - never style words ("Belgian Tripel",
  // "Czech Pilsner", "Irish Stout" are styles brewed anywhere).
  if (field === 'product') return mostSpecific(namedInside(cat, text));
  return null;
}

/** Countries, regions and curated areas named inside a longer text (not short or common names). */
function namedInside(cat: GeoCatalog, text: string): GeoPlace[] {
  const out: GeoPlace[] = [];
  for (const p of cat.places) {
    if (p.kind === 'subdivision') continue; // too many common words ("Central", "Victoria") to find inside text
    for (const term of p.terms) {
      if (term.length < 4 || NOT_INSIDE.has(term)) continue;
      if (wholeWord(text, term)) { out.push(p); break; }
    }
  }
  return out;
}

function coffeeFound(cat: GeoCatalog, text: string): GeoPlace[] {
  const found = namedInside(cat, text).filter((p) => p.kind === 'country' || p.kind === 'coffee');
  for (const id of COFFEE_SUBDIVISIONS) {
    const p = cat.byId.get(id);
    if (p && p.terms.some((t) => wholeWord(text, t))) found.push(p);
  }
  // A subdivision named alongside its country ("Colombia Huila", "Kenya Nyeri" is a coffee region).
  for (const c of found.filter((p) => p.kind === 'country')) {
    for (const p of cat.places) {
      if (p.kind === 'subdivision' && p.country === c.name && p.terms.some((t) => t.length >= 4 && wholeWord(text, t))) found.push(p);
    }
  }
  for (const word of COFFEE_DEMONYMS) {
    if (wholeWord(text, word)) { const p = countryPlace(cat, DEMONYMS[word]); if (p) found.push(p); }
  }
  return found;
}

/**
 * Demonyms that name where a coffee grew. Words that name a roast, a process or a drink instead are left
 * out: French and Italian roast, Swiss Water decaf, Turkish, Greek, Cuban, Irish, Vietnamese and Spanish
 * coffee, American and Viennese.
 */
const COFFEE_DEMONYMS = [
  'colombian', 'ethiopian', 'kenyan', 'brazilian', 'guatemalan', 'costa rican', 'honduran', 'peruvian', 'rwandan', 'burundian',
  'tanzanian', 'ugandan', 'nicaraguan', 'salvadoran', 'panamanian', 'jamaican', 'indonesian', 'mexican', 'bolivian', 'ecuadorian',
  'yemeni', 'indian', 'chinese', 'zambian', 'zimbabwean',
];

/** Bumped whenever a rule here changes what is suggested: a backfill planned with another version is stale. */
export const CLASSIFIER_VERSION = 'cp26.1-rules-2';

export interface GeoSuggestion {
  place: GeoPlace;
  /** Shown with the suggestion: "From the wine’s name". */
  reason: string;
}

export interface SuggestInput {
  preset: string;
  name: string;
  values: Record<string, unknown>;
}

/**
 * A suggestion for an item whose geographic field is empty, or null. Never for a field that has a value
 * (the person's choice stands), and never from roasters, addresses, grapes or generic product types.
 */
export function suggestPlace(cat: GeoCatalog, input: SuggestInput): GeoSuggestion | null {
  const d = suggestDetail(cat, input);
  return d.place ? { place: d.place, reason: d.reason } : null;
}

/**
 * The same decision with its evidence: every place named (`found`), and the one chosen when they agree.
 * `found` with no `place` means the item names more than one place - ambiguous, left alone.
 */
export function suggestDetail(cat: GeoCatalog, input: SuggestInput): { place: GeoPlace | null; found: GeoPlace[]; reason: string; hasValue: boolean } {
  const none = (hasValue = false) => ({ place: null, found: [] as GeoPlace[], reason: '', hasValue });
  const key = GEO_KEY_BY_PRESET[input.preset];
  if (!key) return none();
  const current = input.values[key];
  if (typeof current === 'string' ? current.trim() : current != null) return none(true);
  const name = fold(input.name ?? '');
  const text = (k: string) => (typeof input.values[k] === 'string' ? fold(input.values[k] as string) : '');
  const result = (found: GeoPlace[], reason: string) => ({ place: mostSpecific(found), found: [...new Map(found.map((p) => [p.id, p])).values()], reason, hasValue: false });

  switch (input.preset) {
    case 'restaurants':
      // A cuisine named in the restaurant's name ("Anatolia Turkish Grill"). Never its address or location.
      return name ? result(findPhrases(name, tables(cat).cuisine.filter(([w]) => !NOT_FROM_NAMES.has(w))), 'From the restaurant’s name') : none();
    case 'coffee_beans':
      // The coffee's own name only: a roaster's name or city is not where the beans grew.
      return name && !NOT_A_PLACE.test(name) ? result(coffeeFound(cat, name), 'From the coffee’s name') : none();
    case 'wines': {
      const sources: [string, string][] = [[name, 'From the wine’s name'], [text('c_wine_name'), 'From the label name'], [text('c_producer'), 'From the producer'], [text('c_vineyard'), 'From the vineyard']];
      const found: GeoPlace[] = [];
      let reason = '';
      for (const [t, why] of sources) {
        if (!t) continue;
        const here = [...findPhrases(t, tables(cat).wine), ...namedInside(cat, t)];
        if (here.length && !reason) reason = why;
        found.push(...here);
      }
      return result(found, reason);
    }
    case 'travel': {
      if (!name) return none();
      const q = exactPlace(cat, name, 'travel') ? null : qualifiedPlace(cat, input.name, 'travel');
      if (q === UNRESOLVED) return none(); // "Hidden village, Italy": no suggestion rather than all of Italy
      const exact = exactPlace(cat, name, 'travel') ?? q;
      if (exact) return { place: exact, found: [exact], reason: 'From the destination’s name', hasValue: false };
      return result([...findPhrases(name, tables(cat).travel), ...namedInside(cat, name)], 'From the destination’s name');
    }
    default:
      return none();
  }
}

/** Places matching what someone typed, best first: names that start with it, then any that contain it. */
export function searchPlaces(cat: GeoCatalog, query: string, field?: GeoField, limit = 60): GeoPlace[] {
  const q = fold(query);
  if (!q) return [];
  const boost = (p: GeoPlace) =>
    (field === 'wine' && p.kind === 'wine') || (field === 'coffee' && p.kind === 'coffee') ? 0 : p.kind === 'country' ? 1 : p.kind === 'group' || p.kind === 'region' ? 2 : 3;
  const scored: [number, GeoPlace][] = [];
  for (const p of cat.places) {
    let best = 99;
    for (const t of p.terms) {
      if (t === q) best = Math.min(best, 0);
      else if (t.startsWith(q)) best = Math.min(best, 1);
      else if (t.includes(` ${q}`)) best = Math.min(best, 2);
      else if (t.includes(q)) best = Math.min(best, 3);
    }
    if (best === 99 && p.country && fold(p.country).startsWith(q) && p.kind !== 'subdivision') best = 4;
    if (best < 99) scored.push([best * 10 + boost(p), p]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || b[1].px - a[1].px || a[1].label.localeCompare(b[1].label))
    .slice(0, limit)
    .map(([, p]) => p);
}

/** A few places to show before anything is typed, for a field. */
export function startingPlaces(cat: GeoCatalog, field?: GeoField): GeoPlace[] {
  const pick = (ids: string[]) => ids.map((id) => cat.byId.get(id)).filter((p): p is GeoPlace => !!p);
  if (field === 'wine') return [...cat.places.filter((p) => p.kind === 'wine' && !p.noBoundary), ...pick(['reg:ITA:Toscana', 'reg:ITA:Piemonte', 'country:FRA', 'country:ITA', 'country:ESP'])];
  if (field === 'coffee') return [...pick(['country:ETH', 'country:COL', 'country:BRA', 'country:KEN', 'country:GTM', 'country:CRI']), ...cat.places.filter((p) => p.kind === 'coffee' && !p.noBoundary)];
  if (field === 'cuisine') return pick(['country:ITA', 'country:JPN', 'country:MEX', 'country:IND', 'country:THA', 'country:FRA', 'country:CHN', 'country:TUR', 'group:middle-east', 'group:mediterranean']);
  return pick(['country:ITA', 'country:FRA', 'country:JPN', 'country:USA', 'country:ESP', 'country:GBR']);
}

