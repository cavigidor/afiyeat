// CP26.1: browsing the whole geographic catalog without typing. Two levels, so no screen is a 5,000-row wall:
//   - the top level: multi-country regions, the field's wine or coffee regions, every country A-Z (each
//     with how many places inside it can be chosen), then territories' own subdivisions;
//   - one country: the whole country first, then its regions, its wine and coffee regions, and every state,
//     province or other subdivision A-Z.
// Pure data; the picker renders these rows in a windowed list (components/geo/WindowedList.tsx).
import type { GeoCatalog, GeoPlace } from './catalog';
import type { GeoField } from './classify';

export type BrowseRow =
  | { type: 'header'; key: string; text: string }
  | { type: 'place'; key: string; place: GeoPlace; children: number; hint?: string };

const byName = (a: GeoPlace, b: GeoPlace) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/** Places inside each country (everything but the country itself), by the app's country name. */
export function childrenByCountry(cat: GeoCatalog): Map<string, GeoPlace[]> {
  const cached = CHILDREN.get(cat);
  if (cached) return cached;
  const m = new Map<string, GeoPlace[]>();
  for (const p of cat.places) {
    if (p.kind === 'country' || p.kind === 'group' || !p.country) continue;
    const list = m.get(p.country);
    if (list) list.push(p);
    else m.set(p.country, [p]);
  }
  CHILDREN.set(cat, m);
  return m;
}
const CHILDREN = new WeakMap<GeoCatalog, Map<string, GeoPlace[]>>();

/** Wine or coffee regions are offered at the top only for their own field. */
const areaKindFor = (field?: GeoField) => (field === 'wine' ? 'wine' : field === 'coffee' ? 'coffee' : null);

export function browseTop(cat: GeoCatalog, field?: GeoField): BrowseRow[] {
  const kids = childrenByCountry(cat);
  const rows: BrowseRow[] = [];
  const area = areaKindFor(field);
  if (area) {
    const areas = cat.places.filter((p) => p.kind === area).sort(byName);
    rows.push({ type: 'header', key: 'h-areas', text: area === 'wine' ? 'Wine regions' : 'Coffee-growing regions' });
    for (const p of areas) rows.push({ type: 'place', key: p.id, place: p, children: 0 });
  }
  const groups = cat.places.filter((p) => p.kind === 'group').sort(byName);
  rows.push({ type: 'header', key: 'h-groups', text: 'Multi-country regions' });
  for (const p of groups) rows.push({ type: 'place', key: p.id, place: p, children: 0 });
  const countries = cat.places.filter((p) => p.kind === 'country').sort(byName);
  let letter = '';
  for (const p of countries) {
    const first = p.name.normalize('NFD').charAt(0).toUpperCase();
    if (first !== letter) {
      letter = first;
      rows.push({ type: 'header', key: `h-${letter}`, text: letter });
    }
    rows.push({ type: 'place', key: p.id, place: p, children: kids.get(p.name)?.length ?? 0 });
  }
  // Territories and other areas Natural Earth maps but the app doesn't count as countries (Bermuda, Hong
  // Kong, Greenland...): their subdivisions are listed directly, named with the territory.
  const countryNames = new Set(countries.map((p) => p.name));
  const other = [...kids].filter(([c]) => !countryNames.has(c)).sort(([a], [b]) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  if (other.length) {
    rows.push({ type: 'header', key: 'h-territories', text: 'Territories and other areas' });
    for (const [territory, list] of other) {
      for (const p of list.sort(byName)) rows.push({ type: 'place', key: p.id, place: p, children: 0, hint: `${p.typeLabel} · ${territory}` });
    }
  }
  return rows;
}

export function browseCountry(cat: GeoCatalog, country: string): BrowseRow[] {
  const self = cat.places.find((p) => p.kind === 'country' && p.name === country);
  const inside = childrenByCountry(cat).get(country) ?? [];
  const rows: BrowseRow[] = [];
  if (self) rows.push({ type: 'place', key: self.id, place: self, children: 0, hint: `All of ${country}` });
  const section = (text: string, list: GeoPlace[]) => {
    if (!list.length) return;
    rows.push({ type: 'header', key: `h-${text}`, text });
    for (const p of list.sort(byName)) rows.push({ type: 'place', key: p.id, place: p, children: 0 });
  };
  section('Regions', inside.filter((p) => p.kind === 'region'));
  section('Wine regions', inside.filter((p) => p.kind === 'wine'));
  section('Coffee-growing regions', inside.filter((p) => p.kind === 'coffee'));
  section('States, provinces and other subdivisions', inside.filter((p) => p.kind === 'subdivision'));
  return rows;
}

/** Every choosable place is reachable by browsing: the top level, plus each country's own page. */
export function browseReach(cat: GeoCatalog, field?: GeoField): Set<string> {
  const seen = new Set<string>();
  for (const r of browseTop(cat, field)) if (r.type === 'place') seen.add(r.place.id);
  for (const c of cat.places) if (c.kind === 'country') for (const r of browseCountry(cat, c.name)) if (r.type === 'place') seen.add(r.place.id);
  return seen;
}
