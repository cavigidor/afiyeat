// Achievements (CP6): turning what people typed into countries, conservatively.
//
// Three fields feed country-based badges, each with its own rule:
//   - Travel's Country (c_country)        -> the country visited        (Globetrotter)
//   - Restaurants' Cuisine (c_cuisine)    -> the cuisine's country       (Around the World)
//   - Coffee Beans' Origin (c_origin)     -> where the coffee was grown  (Bean Explorer)
// Nothing is ever inferred from a name, an address, the roaster, or where the person is. A value that
// doesn't clearly name exactly one country counts for nothing - it's skipped, not guessed.
//
// CP26.1: the place selector saves labels like "Tuscany, Italy", "Cauca (Department), Colombia" or
// "Middle East". All three readers treat them alike: a whole country is that country; after a comma the
// last part decides when it is exactly a country; a multi-country region is never a country (it is
// counted as regional, not as unclear). My World counts with the same rule (lib/geo/countryOf.ts), and a
// test checks every place in the catalog gives the same country both ways.
import { GROUPS } from '@/lib/geo/curated';

/** Every country, by the name shown, with the other ways people commonly write it. */
export const COUNTRIES: Record<string, string[]> = {
  Afghanistan: [], Albania: [], Algeria: [], Andorra: [], Angola: [], 'Antigua and Barbuda': [], Argentina: [], Armenia: [],
  Australia: [], Austria: [], Azerbaijan: [], Bahamas: ['the bahamas'], Bahrain: [], Bangladesh: [], Barbados: [], Belarus: [],
  Belgium: [], Belize: [], Benin: [], Bhutan: [], Bolivia: [], 'Bosnia and Herzegovina': ['bosnia', 'bosnia & herzegovina'],
  Botswana: [], Brazil: ['brasil'], Brunei: [], Bulgaria: [], 'Burkina Faso': [], Burundi: [], 'Cabo Verde': ['cape verde'],
  Cambodia: [], Cameroon: [], Canada: [], 'Central African Republic': [], Chad: [], Chile: [], China: ['prc', "people's republic of china"],
  Colombia: [], Comoros: [], Congo: ['republic of the congo', 'congo-brazzaville'], 'Costa Rica': [], "Côte d'Ivoire": ['cote d\'ivoire', 'ivory coast'],
  Croatia: [], Cuba: [], Cyprus: [], Czechia: ['czech republic'], 'DR Congo': ['democratic republic of the congo', 'drc', 'congo-kinshasa'],
  Denmark: [], Djibouti: [], Dominica: [], 'Dominican Republic': [], Ecuador: [], Egypt: [], 'El Salvador': [], 'Equatorial Guinea': [],
  Eritrea: [], Estonia: [], Eswatini: ['swaziland'], Ethiopia: [], Fiji: [], Finland: [], France: [], Gabon: [], Gambia: ['the gambia'],
  Georgia: [], Germany: ['deutschland'], Ghana: [], Greece: [], Grenada: [], Guatemala: [], Guinea: [], 'Guinea-Bissau': [], Guyana: [],
  Haiti: [], Honduras: [], Hungary: [], Iceland: [], India: [], Indonesia: [], Iran: [], Iraq: [], Ireland: ['republic of ireland'],
  Israel: [], Italy: ['italia'], Jamaica: [], Japan: [], Jordan: [], Kazakhstan: [], Kenya: [], Kiribati: [], Kosovo: [], Kuwait: [],
  Kyrgyzstan: [], Laos: ['lao pdr'], Latvia: [], Lebanon: [], Lesotho: [], Liberia: [], Libya: [], Liechtenstein: [], Lithuania: [],
  Luxembourg: [], Madagascar: [], Malawi: [], Malaysia: [], Maldives: [], Mali: [], Malta: [], 'Marshall Islands': [], Mauritania: [],
  Mauritius: [], Mexico: ['méxico'], Micronesia: [], Moldova: [], Monaco: [], Mongolia: [], Montenegro: [], Morocco: [], Mozambique: [],
  Myanmar: ['burma'], Namibia: [], Nauru: [], Nepal: [], Netherlands: ['the netherlands', 'holland'], 'New Zealand': [], Nicaragua: [],
  Niger: [], Nigeria: [], 'North Korea': ['dprk'], 'North Macedonia': ['macedonia'], Norway: [], Oman: [], Pakistan: [], Palau: [],
  Palestine: [], Panama: [], 'Papua New Guinea': ['png'], Paraguay: [], Peru: ['perú'], Philippines: ['the philippines'], Poland: [],
  Portugal: [], Qatar: [], Romania: [], Russia: ['russian federation'], Rwanda: [], 'Saint Kitts and Nevis': [], 'Saint Lucia': [],
  'Saint Vincent and the Grenadines': [], Samoa: [], 'San Marino': [], 'São Tomé and Príncipe': ['sao tome and principe'], 'Saudi Arabia': [],
  Senegal: [], Serbia: [], Seychelles: [], 'Sierra Leone': [], Singapore: [], Slovakia: [], Slovenia: [], 'Solomon Islands': [], Somalia: [],
  'South Africa': [], 'South Korea': ['republic of korea'], 'South Sudan': [], Spain: ['españa'], 'Sri Lanka': [], Sudan: [], Suriname: [],
  Sweden: [], Switzerland: [], Syria: [], Taiwan: [], Tajikistan: [], Tanzania: [], Thailand: [], 'Timor-Leste': ['east timor'], Togo: [],
  Tonga: [], 'Trinidad and Tobago': [], Tunisia: [], 'Türkiye': ['turkey', 'turkiye'], Turkmenistan: [], Tuvalu: [], Uganda: [], Ukraine: [],
  'United Arab Emirates': ['uae'], 'United Kingdom': ['uk', 'u.k.', 'great britain', 'britain', 'england', 'scotland', 'wales', 'northern ireland'],
  'United States': ['usa', 'u.s.a.', 'us', 'u.s.', 'united states of america'], Uruguay: [], Uzbekistan: [], Vanuatu: [], 'Vatican City': ['holy see'],
  Venezuela: [], Vietnam: ['viet nam'], Yemen: [], Zambia: [], Zimbabwe: [],
};

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.]+$/, '');

const COUNTRY_BY_NAME = new Map<string, string>();
for (const [name, aliases] of Object.entries(COUNTRIES)) {
  COUNTRY_BY_NAME.set(fold(name), name);
  for (const a of aliases) COUNTRY_BY_NAME.set(fold(a), name);
}

const GROUP_NAMES_FOLDED = new Set(GROUPS.flatMap((g) => [g.name, ...g.aliases]).map((n) => fold(n)));

/** A multi-country region chosen in the selector ("Middle East", "Scandinavia"): never one country. */
export function isMultiCountryRegion(value: unknown): boolean {
  return typeof value === 'string' && GROUP_NAMES_FOLDED.has(fold(value));
}

/** "Head, Country": the head and the country when the last part after a comma is exactly a country. */
function afterComma(value: string): { head: string; country: string } | null {
  const i = value.lastIndexOf(',');
  if (i < 0) return null;
  const country = countryFromName(value.slice(i + 1));
  const head = value.slice(0, i).trim();
  if (!country || !head) return null;
  return { head, country };
}

/** Territories whose names contain a country's ("American Samoa" is not Samoa): not counted as countries. */
const TERRITORIES = ['american samoa', 'northern cyprus', 'united states minor outlying islands', 'united states virgin islands', 'us virgin islands'];
const TERRITORY_RE = new RegExp(`\\b(${TERRITORIES.join('|')})\\b`);

/** Provinces that share a country's name: "Luxembourg, Belgium" is a place in Belgium, not a blend. */
const ALSO_PROVINCES = new Set(['luxembourg', 'georgia']);

/** The one country a short value names exactly ("Japan", "USA", "Türkiye"), or null. */
export function countryFromName(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return COUNTRY_BY_NAME.get(fold(value)) ?? null;
}

/**
 * Travel's Country field. The whole value must be a country, or end in one after a comma ("Kyoto, Japan").
 * "Georgia, USA" is the United States, not Georgia: the last part decides.
 */
export function travelCountry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const whole = countryFromName(value);
  if (whole) return whole;
  const parts = value.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? countryFromName(parts[parts.length - 1]) : null;
}

/** Cuisine words that name exactly one country (regional styles of one country included). */
const CUISINES: Record<string, string> = {
  afghan: 'Afghanistan', albanian: 'Albania', algerian: 'Algeria', american: 'United States', argentine: 'Argentina', argentinian: 'Argentina',
  armenian: 'Armenia', australian: 'Australia', austrian: 'Austria', azerbaijani: 'Azerbaijan', bangladeshi: 'Bangladesh', belgian: 'Belgium',
  bolivian: 'Bolivia', bosnian: 'Bosnia and Herzegovina', brazilian: 'Brazil', british: 'United Kingdom', english: 'United Kingdom',
  scottish: 'United Kingdom', welsh: 'United Kingdom', bulgarian: 'Bulgaria', burmese: 'Myanmar', cambodian: 'Cambodia', khmer: 'Cambodia',
  canadian: 'Canada', chilean: 'Chile', chinese: 'China', cantonese: 'China', sichuan: 'China', szechuan: 'China', hunan: 'China',
  shanghainese: 'China', colombian: 'Colombia', 'costa rican': 'Costa Rica', croatian: 'Croatia', cuban: 'Cuba', czech: 'Czechia',
  danish: 'Denmark', dominican: 'Dominican Republic', dutch: 'Netherlands', ecuadorian: 'Ecuador', egyptian: 'Egypt',
  eritrean: 'Eritrea', ethiopian: 'Ethiopia', filipino: 'Philippines', finnish: 'Finland', french: 'France', georgian: 'Georgia',
  german: 'Germany', ghanaian: 'Ghana', greek: 'Greece', guatemalan: 'Guatemala', haitian: 'Haiti', honduran: 'Honduras',
  hungarian: 'Hungary', icelandic: 'Iceland', indian: 'India', indonesian: 'Indonesia', iranian: 'Iran', persian: 'Iran', iraqi: 'Iraq',
  irish: 'Ireland', israeli: 'Israel', italian: 'Italy', neapolitan: 'Italy', sicilian: 'Italy', jamaican: 'Jamaica', japanese: 'Japan',
  jordanian: 'Jordan', kenyan: 'Kenya', korean: 'South Korea', 'south korean': 'South Korea', laotian: 'Laos', lao: 'Laos',
  lebanese: 'Lebanon', lithuanian: 'Lithuania', malaysian: 'Malaysia', maltese: 'Malta', mexican: 'Mexico', mongolian: 'Mongolia',
  moroccan: 'Morocco', nepalese: 'Nepal', nepali: 'Nepal', nigerian: 'Nigeria', norwegian: 'Norway', pakistani: 'Pakistan',
  palestinian: 'Palestine', peruvian: 'Peru', polish: 'Poland', portuguese: 'Portugal', romanian: 'Romania', russian: 'Russia',
  salvadoran: 'El Salvador', 'saudi arabian': 'Saudi Arabia', senegalese: 'Senegal', serbian: 'Serbia', singaporean: 'Singapore',
  slovak: 'Slovakia', slovenian: 'Slovenia', somali: 'Somalia', 'south african': 'South Africa', spanish: 'Spain', basque: 'Spain',
  catalan: 'Spain', 'sri lankan': 'Sri Lanka', sudanese: 'Sudan', swedish: 'Sweden', swiss: 'Switzerland', syrian: 'Syria',
  taiwanese: 'Taiwan', tanzanian: 'Tanzania', thai: 'Thailand', tibetan: 'China', trinidadian: 'Trinidad and Tobago', tunisian: 'Tunisia',
  turkish: 'Türkiye', ugandan: 'Uganda', ukrainian: 'Ukraine', uruguayan: 'Uruguay', uzbek: 'Uzbekistan', venezuelan: 'Venezuela',
  vietnamese: 'Vietnam', yemeni: 'Yemen',
};

/**
 * Words that mean the value is about a region, a mix or a style rather than one country. When one appears,
 * the cuisine counts for nothing ("Asian", "Mediterranean", "Japanese fusion", "Pan-Asian", "Latin").
 */
const AMBIGUOUS = /\b(asian|pan-?asian|mediterranean|european|fusion|latin|latino|middle eastern|mideast|levantine|african|caribbean|nordic|scandinavian|balkan|south american|central american|north african|west african|east african|international|global|world|tex-?mex|cajun|creole|soul|southern|new american|contemporary|modern|eclectic|halal|kosher|vegan|vegetarian|seafood|steakhouse|bbq|barbecue|pizza|burgers?|sushi|ramen|tapas|brunch|bakery|cafe|diner|street food|nikkei)\b/i;

/**
 * The country of a cuisine ("Italian" -> Italy; "Turkish" -> Türkiye). Exactly one country word, nothing
 * that makes it regional or mixed, and nothing else that isn't a separator - otherwise null.
 * Free-text like "Italian, wood-fired" is too loose to trust and also returns null.
 */
export function cuisineCountry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const whole = countryFromName(value);
  if (whole) return whole; // "Central African Republic" is a country, not "African"
  const labelled = afterComma(value);
  if (labelled) return labelled.country; // "Tuscany, Italy": the regional cuisine of one country
  const text = fold(value);
  if (!text || AMBIGUOUS.test(text)) return null;
  // "Italian", "Italian food", "Italian cuisine", "Italian restaurant"
  const core = text.replace(/\b(food|cuisine|restaurant|kitchen|cooking|style)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const direct = CUISINES[core] ?? countryFromName(core);
  if (direct) return direct;
  // Several parts ("Italian, Pizza" or "Peruvian & Japanese"): only when every part names the same country.
  const parts = core.split(/\s*(?:,|\/|&|\+|\band\b|-)\s*/).filter(Boolean);
  if (parts.length < 2) return null;
  const found = parts.map((p) => CUISINES[p] ?? countryFromName(p));
  if (found.some((c) => !c)) return null;
  return new Set(found).size === 1 ? found[0] : null;
}

/** Coffee-growing regions sold under their own name, each wholly inside one country. */
const COFFEE_REGIONS: Record<string, string> = {
  yirgacheffe: 'Ethiopia', sidamo: 'Ethiopia', sidama: 'Ethiopia', guji: 'Ethiopia', harrar: 'Ethiopia', harar: 'Ethiopia', limu: 'Ethiopia',
  huila: 'Colombia', narino: 'Colombia', cauca: 'Colombia', tolima: 'Colombia', sumatra: 'Indonesia', java: 'Indonesia', sulawesi: 'Indonesia',
  'aceh': 'Indonesia', kona: 'United States', 'blue mountain': 'Jamaica', tarrazu: 'Costa Rica', huehuetenango: 'Guatemala',
  'cerrado': 'Brazil', 'sul de minas': 'Brazil', 'mogiana': 'Brazil', kiambu: 'Kenya', nyeri: 'Kenya', kirinyaga: 'Kenya', yunnan: 'China',
  chiapas: 'Mexico', oaxaca: 'Mexico', veracruz: 'Mexico', 'boquete': 'Panama', kilimanjaro: 'Tanzania',
};

/**
 * The single country a coffee was grown in. A blend ("Ethiopia & Kenya"), a region shared by several
 * countries, or anything unrecognised returns null. Only the Origin field is ever read - never the roaster.
 */
export function coffeeOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = fold(value);
  if (!text || /\b(blend|various|multiple|mixed|house)\b/.test(text) || TERRITORY_RE.test(text)) return null;
  const whole = countryFromName(value);
  if (whole) return whole; // "Trinidad and Tobago" is one country
  const labelled = afterComma(value);
  if (labelled) {
    // "Huila, Colombia"; "Huíla, Angola" is Angola's province. "Kenya, Ethiopia" names two countries: a blend.
    const headCountry = countryFromName(labelled.head);
    return headCountry && headCountry !== labelled.country && !ALSO_PROVINCES.has(fold(labelled.head)) ? null : labelled.country;
  }
  const parts = text.split(/\s*(?:,|\/|&|\+|\band\b)\s*/).filter(Boolean);
  const found = new Set<string>();
  for (const p of parts) {
    const exact = countryFromName(p) ?? COFFEE_REGIONS[p];
    if (exact) {
      found.add(exact);
      continue;
    }
    // "Ethiopia Guji", "Colombia El Paraíso", "Kenya AA Kiambu": a country or known region named inside.
    for (const c of namedInside(p)) found.add(c);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** Short aliases and everyday words that are also country names are never matched inside longer text. */
const NOT_INSIDE = new Set(['us', 'u.s', 'u.s.', 'uk', 'u.k', 'u.k.', 'uae', 'png', 'drc', 'dprk', 'prc', 'georgia', 'jordan', 'chad', 'turkey', 'guinea', 'niger', 'congo', 'java', 'cauca']);
const INSIDE = [
  ...[...COUNTRY_BY_NAME.entries()].filter(([k]) => !NOT_INSIDE.has(k)),
  ...Object.entries(COFFEE_REGIONS).filter(([k]) => !NOT_INSIDE.has(k)),
].sort((a, b) => b[0].length - a[0].length);

function namedInside(text: string): string[] {
  const out: string[] = [];
  let rest = ` ${text} `;
  for (const [key, country] of INSIDE) {
    const needle = ` ${key} `;
    if (rest.includes(needle)) {
      out.push(country);
      rest = rest.split(needle).join(' ');
    }
  }
  return out;
}
