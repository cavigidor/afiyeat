// CP22: every country on the globe, by the name Afiyeat uses, searchable by the ways people write it.
import { COUNTRIES } from '@/lib/achievements/normalize';
import { APP_COUNTRY_A3 } from '@/lib/globe/countryCodes';
import type { CountryAtlas, CountryMeta } from './geo';
import atlasJson from './assets/countries.json';

const ATLAS = atlasJson as CountryAtlas;

export const NAME_BY_A3 = new Map(Object.entries(APP_COUNTRY_A3).map(([name, a3]) => [a3, name]));
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every country on the globe, with the name Afiyeat uses and what people type for it. */
export interface PlaceRow { a3: string; name: string; search: string; meta: CountryMeta }
export const PLACES: PlaceRow[] = ATLAS.countries
  .map((c) => {
    const name = NAME_BY_A3.get(c.a3) ?? c.admin;
    const aliases = NAME_BY_A3.has(c.a3) ? COUNTRIES[name] ?? [] : [];
    return { a3: c.a3, name, search: fold([name, c.name, c.long, c.admin, c.a3, c.a2 ?? '', ...aliases].join(' ')), meta: c };
  })
  .sort((a, b) => a.name.localeCompare(b.name));
export const PLACE_BY_A3 = new Map(PLACES.map((p) => [p.a3, p]));

export function searchPlaces(q: string): PlaceRow[] {
  const f = fold(q);
  if (!f) return PLACES;
  const starts = PLACES.filter((p) => fold(p.name).startsWith(f));
  const rest = PLACES.filter((p) => !starts.includes(p) && p.search.includes(f));
  return [...starts, ...rest];
}

