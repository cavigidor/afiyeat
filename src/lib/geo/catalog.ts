// CP26: every place Afiyeat can file an experience under - countries, their subdivisions (states, provinces,
// regions), wine and coffee regions, and multi-country regions - with what each one covers on the globe.
// Built in memory from the bundled Natural Earth data (src/components/globe/assets) and lib/geo/curated.ts.
// Nothing here is fetched from a map service or stored.
import { COUNTRIES } from '@/lib/achievements/normalize';
import { APP_COUNTRY_A3 } from '@/lib/globe/countryCodes';
import atlasJson from '@/components/globe/assets/countries.json';
import { AREAS, GROUP_NAMES, GROUPED_COUNTRIES, GROUPS } from './curated';

export type GeoKind = 'country' | 'subdivision' | 'region' | 'wine' | 'coffee' | 'group';

export interface GeoPlace {
  /** country:ITA · adm:US-CA · reg:ITA:Toscana · area:bordeaux · group:middle-east */
  id: string;
  /** "Tuscany" */
  name: string;
  /** What is saved in the item's field, and shown: "Tuscany, Italy", "Italy", "Middle East". */
  label: string;
  kind: GeoKind;
  /** "Country", "State", "Region", "Wine region", "Multi-country region"... */
  typeLabel: string;
  /** The app's name for the country it lies in (null for a multi-country region). */
  country: string | null;
  /** Folded names and other spellings, for search. The first is the name. */
  terms: string[];
  /** Natural Earth countries (ADM0_A3) the place covers on the globe: a country, or a region's members. */
  countries: string[];
  /** Subdivision ids (admin1.png) the place covers on the globe. */
  admin: number[];
  /** No reliable boundary in the datasets used: nothing is shaded, and the app says so. */
  noBoundary: boolean;
  /** Said with the highlight when the shading is an approximation (or there's none). */
  note?: string;
  /** For multi-country regions: the definition used. */
  basis?: string;
  /** Members, for multi-country regions (app country names). */
  members?: string[];
  /** Where to turn the globe, and how far out to look (degrees). */
  lon: number;
  lat: number;
  r: number;
  /** Size on the ID texture, for "most specific first". */
  px: number;
}

export interface Admin1Data {
  width: number;
  height: number;
  columns: string[];
  rows: [number, string, string, string, string, string[], string, string, string, number, number, number, number, number[]][];
}

export interface GeoCatalog {
  places: GeoPlace[];
  byId: Map<string, GeoPlace>;
  /** Folded label -> place (labels are unique). */
  byLabel: Map<string, GeoPlace>;
  /** Folded name or other spelling -> every place with it. */
  byTerm: Map<string, GeoPlace[]>;
  /** Subdivision id -> its row, and the country (ADM0_A3) it belongs to. */
  adminA3: Map<number, string>;
}

interface AtlasCountry { id: number; a3: string; name: string; admin: string; lon: number; lat: number; r: number; px: number }
const ATLAS = (atlasJson as { countries: AtlasCountry[] }).countries;
const ATLAS_BY_A3 = new Map(ATLAS.map((c) => [c.a3, c]));
const APP_NAME_BY_A3 = new Map(Object.entries(APP_COUNTRY_A3).map(([name, a3]) => [a3, name]));

/** Lower case, accents and punctuation folded: "Côte-d’Or" -> "cote d'or". */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TYPE_LABELS: Record<string, string> = {
  'Metropolitan department': 'Department', 'Overseas department': 'Department', 'Autonomous Community': 'Autonomous community',
  'Administrative State': 'Region', 'Extra area': 'District',
};

function centerOf(parts: { lon: number; lat: number; r: number; px: number }[]) {
  const total = parts.reduce((s, p) => s + Math.max(1, p.px), 0) || 1;
  const lat = parts.reduce((s, p) => s + p.lat * Math.max(1, p.px), 0) / total;
  // Longitudes averaged on the circle (a region across the antimeridian stays together).
  const x = parts.reduce((s, p) => s + Math.cos((p.lon * Math.PI) / 180) * Math.max(1, p.px), 0);
  const y = parts.reduce((s, p) => s + Math.sin((p.lon * Math.PI) / 180) * Math.max(1, p.px), 0);
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  const r = Math.max(...parts.map((p) => Math.hypot(p.lon - lon, p.lat - lat) + p.r), 1);
  return { lon, lat, r: Math.min(r, 60), px: parts.reduce((s, p) => s + p.px, 0) };
}

export function buildCatalog(admin1: Admin1Data): GeoCatalog {
  const places: GeoPlace[] = [];
  const add = (p: GeoPlace) => { places.push(p); return p; };
  const aliasIds = new Map<string, GeoPlace>();

  // Countries: the app's 197, with the ways people write them.
  for (const [name, a3] of Object.entries(APP_COUNTRY_A3)) {
    const c = ATLAS_BY_A3.get(a3);
    if (!c) continue;
    add({
      id: `country:${a3}`, name, label: name, kind: 'country', typeLabel: 'Country', country: name,
      terms: [fold(name), ...(COUNTRIES[name] ?? []).map(fold)], countries: [a3], admin: [], noBoundary: false,
      lon: c.lon, lat: c.lat, r: c.r, px: c.px,
    });
  }

  // Subdivisions. Natural Earth splits a few into several features with one ISO code; those are one place.
  type Row = Admin1Data['rows'][number];
  const rows = admin1.rows;
  const adminA3 = new Map<number, string>();
  const byIso = new Map<string, Row>();
  const subByAdminId = new Map<number, GeoPlace>();
  const countryNameOf = (a3: string) => APP_NAME_BY_A3.get(a3) ?? ATLAS_BY_A3.get(a3)?.admin ?? a3;
  // Natural Earth occasionally puts a region's English name on one of its provinces (Genova -> "Liguria");
  // where a grouped region has that name, the province keeps its own.
  const groupNames = new Set<string>();
  for (const [a3, column] of Object.entries(GROUPED_COUNTRIES)) {
    for (const row of rows) {
      if (row[1] !== a3) continue;
      const g = (column === 'region' ? row[6] : row[7]).trim();
      if (g) groupNames.add(`${a3}|${fold(GROUP_NAMES[a3]?.[g]?.name ?? g)}`);
    }
  }
  const nameOf = (row: Row) => {
    const en = (row[4] || '').trim();
    const local = (row[3] || '').trim();
    if (en && local && fold(en) !== fold(local) && groupNames.has(`${row[1]}|${fold(en)}`)) return local;
    return en || local;
  };
  const merged = new Map<string, Row[]>();
  for (const row of rows) {
    adminA3.set(row[0], row[1]);
    if (row[2] && !byIso.has(row[2])) byIso.set(row[2], row);
    const key = row[2] ? `${row[1]}|${row[2]}` : `${row[1]}|#${row[0]}`;
    merged.set(key, [...(merged.get(key) ?? []), row]);
  }
  const subs: { parts: Row[]; name: string; country: string; typeLabel: string }[] = [];
  const labelCount = new Map<string, number>();
  for (const parts of merged.values()) {
    const main = parts.reduce((a, b) => (b[12] > a[12] ? b : a));
    const name = nameOf(main);
    if (!name) continue;
    const country = countryNameOf(main[1]);
    const typeLabel = TYPE_LABELS[main[8]] ?? (main[8] || 'Region');
    subs.push({ parts, name, country, typeLabel });
    const k = fold(`${name}, ${country}`);
    labelCount.set(k, (labelCount.get(k) ?? 0) + 1);
  }
  const typedCount = new Map<string, number>();
  for (const s of subs) {
    if ((labelCount.get(fold(`${s.name}, ${s.country}`)) ?? 0) < 2) continue;
    const k = fold(`${s.name} (${s.typeLabel}), ${s.country}`);
    typedCount.set(k, (typedCount.get(k) ?? 0) + 1);
  }
  for (const { parts, name, country, typeLabel } of subs) {
    const main = parts.reduce((a, b) => (b[12] > a[12] ? b : a));
    const iso = main[2];
    let label = `${name}, ${country}`;
    if ((labelCount.get(fold(label)) ?? 0) > 1) {
      label = `${name} (${typeLabel}), ${country}`;
      if ((typedCount.get(fold(label)) ?? 0) > 1) label = `${name} (${iso || `#${main[0]}`}), ${country}`;
    }
    const terms = new Set<string>([fold(name)]);
    for (const row of parts) for (const t of [row[3], ...row[5]]) if (t && !groupNames.has(`${row[1]}|${fold(t)}`)) terms.add(fold(t));
    const p = add({
      id: `adm:${iso || `${main[1]}-${main[0]}`}`, name, label, kind: 'subdivision', typeLabel, country,
      terms: [...terms].filter(Boolean),
      countries: [], admin: parts.flatMap((row) => [row[0], ...row[13]]), noBoundary: false,
      lon: main[9], lat: main[10], r: Math.max(...parts.map((row) => row[11])), px: parts.reduce((t, row) => t + row[12], 0),
    });
    for (const row of parts) subByAdminId.set(row[0], p);
  }

  // Groupings of subdivisions into larger regions (Tuscany = its ten provinces).
  for (const [a3, column] of Object.entries(GROUPED_COUNTRIES)) {
    const members = new Map<string, Row[]>();
    for (const row of rows) {
      if (row[1] !== a3) continue;
      const g = (column === 'region' ? row[6] : row[7]).trim();
      if (!g) continue;
      members.set(g, [...(members.get(g) ?? []), row]);
    }
    for (const [raw, list] of members) {
      const naming = GROUP_NAMES[a3]?.[raw];
      const name = naming?.name ?? raw;
      const terms = [...new Set([fold(name), fold(raw), ...(naming?.aliases ?? []).map(fold)])];
      if (list.length === 1) {
        // A region that is a single subdivision (La Rioja, Madrid): one place, known by both names.
        const only = subByAdminId.get(list[0][0]);
        if (only) {
          only.terms = [...new Set([...only.terms, ...terms])];
          aliasIds.set(`reg:${a3}:${raw}`, only);
        }
        continue;
      }
      const c = centerOf(list.map((row) => ({ lon: row[9], lat: row[10], r: row[11], px: row[12] })));
      add({
        id: `reg:${a3}:${raw}`, name, label: `${name}, ${countryNameOf(a3)}`, kind: 'region',
        typeLabel: a3 === 'GBR' ? 'Country of the UK' : 'Region', country: countryNameOf(a3), terms,
        countries: [], admin: list.flatMap((row) => [row[0], ...row[13]]), noBoundary: false, ...c,
      });
    }
  }

  // Wine and coffee regions.
  for (const a of AREAS) {
    const parts = a.areas.map((iso) => byIso.get(iso)).filter((row): row is Row => !!row);
    const country = places.find((p) => p.id === `country:${APP_COUNTRY_A3[a.country]}`);
    const c = parts.length
      ? centerOf(parts.map((row) => ({ lon: row[9], lat: row[10], r: row[11], px: row[12] })))
      : { lon: country?.lon ?? 0, lat: country?.lat ?? 0, r: country?.r ?? 10, px: 0 };
    add({
      id: `area:${a.id}`, name: a.name, label: `${a.name}, ${a.country}`, kind: a.kind,
      typeLabel: a.kind === 'wine' ? 'Wine region' : 'Coffee region', country: a.country,
      terms: [...new Set([fold(a.name), ...a.aliases.map(fold)])],
      countries: [], admin: parts.flatMap((row) => [row[0], ...row[13]]), noBoundary: parts.length === 0,
      note: parts.length ? a.note : `There’s no reliable boundary for this region in Afiyeat’s map data, so it isn’t shaded - and ${a.country} isn’t shaded in its place.`,
      ...c,
    });
  }

  // Multi-country regions.
  for (const g of GROUPS) {
    const a3s = g.countries.map((n) => APP_COUNTRY_A3[n]).filter(Boolean);
    const parts = a3s.map((a3) => ATLAS_BY_A3.get(a3)).filter((x): x is AtlasCountry => !!x);
    add({
      id: `group:${g.id}`, name: g.name, label: g.name, kind: 'group', typeLabel: 'Multi-country region', country: null,
      terms: [...new Set([fold(g.name), ...g.aliases.map(fold)])], countries: a3s, admin: [], noBoundary: false,
      basis: g.basis, members: g.countries, ...centerOf(parts),
    });
  }

  const byId = new Map(places.map((p) => [p.id, p]));
  for (const [id, p] of aliasIds) if (!byId.has(id)) byId.set(id, p);
  const byLabel = new Map(places.map((p) => [fold(p.label), p]));
  const byTerm = new Map<string, GeoPlace[]>();
  for (const p of places) for (const t of p.terms) byTerm.set(t, [...(byTerm.get(t) ?? []), p]);
  return { places, byId, byLabel, byTerm, adminA3 };
}

let loading: Promise<GeoCatalog> | null = null;
let loaded: GeoCatalog | null = null;

/** The catalog, built once on first use (the subdivision data is a separate, lazily loaded chunk). */
export function loadGeoCatalog(): Promise<GeoCatalog> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= import('@/components/globe/assets/admin1.json')
    .then((m) => (loaded = buildCatalog((m.default ?? m) as unknown as Admin1Data)))
    .catch((e) => { loading = null; throw e; });
  return loading;
}

/** The catalog if it has already been loaded (for render paths that can't wait). */
export function geoCatalogIfLoaded(): GeoCatalog | null {
  return loaded;
}
