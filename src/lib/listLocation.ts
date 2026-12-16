import type { AppleFilled } from '@/lib/appleMaps';
import { COUNTRIES, countryFromName } from '@/lib/achievements/normalize';
import { postalRegions } from '@/lib/geography/postalRegions';
import populatedPlaces from '@/lib/geography/populatedPlaces.json';

export interface ListLocation {
  address?: string | null;
  appleFilled?: AppleFilled;
  countryCode?: string | null;
}

export const normalizeLocation = (value: string) =>
  value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();

// NYC311 confirms the borough/county relationships. Apply the aliases only
// to explicit locality components, never to a street name or a similar city.
const boroughs = new Map([
  ['manhattan', 'new york county'], ['brooklyn', 'kings county'], ['queens', 'queens county'],
  ['staten island', 'richmond county'], ['bronx', 'bronx county'], ['the bronx', 'bronx county'],
]);
// The public-domain Natural Earth 5.1.2 name index contains only city/region
// names and country codes. No user data or provider resolutions are indexed.
const countries = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const countryCodes = new Map<string, string>();
for (let first = 65; first <= 90; first++) {
  for (let second = 65; second <= 90; second++) {
    const code = String.fromCharCode(first, second);
    // CLDR aliases such as FX can display "France" too. Index canonical
    // territories only so the alias cannot replace the populated-place code.
    if (new Intl.Locale(`und-${code}`).region !== code) continue;
    const name = countries.of(code);
    if (name && name !== code) countryCodes.set(normalizeLocation(name), code);
  }
}
countryCodes.set('turkiye', 'TR');
const byCity = new Map<string, { country: string; region: string }[]>();
const byRegion = new Map<string, Map<string, string>>();
for (const [country, region, ...names] of populatedPlaces) {
  const regions = byRegion.get(country) ?? new Map<string, string>();
  if (region) regions.set(normalizeLocation(region), region);
  byRegion.set(country, regions);
  for (const name of new Set(names.map(normalizeLocation))) {
    if (!name) continue;
    const occurrences = byCity.get(name) ?? [];
    if (!occurrences.some((place) => place.country === country && place.region === region)) occurrences.push({ country, region });
    byCity.set(name, occurrences);
  }
}

// NYC Department of Finance's Manhattan ZIP map. Only use a listed ZIP with
// an explicit New York, NY locality, and never infer a neighborhood from ZIP.
const manhattanZips = new Set([
  '10001', '10002', '10003', '10004', '10005', '10006', '10007', '10009',
  '10010', '10011', '10012', '10013', '10014', '10016', '10017', '10018',
  '10019', '10020', '10021', '10022', '10023', '10024', '10025', '10026',
  '10027', '10028', '10029', '10030', '10031', '10032', '10033', '10034',
  '10035', '10036', '10037', '10038', '10039', '10040', '10044', '10128', '10280',
]);
// Public neighborhood names are safe only as explicit components in a
// corroborated city. The small lists are sourced from local visitor agencies.
const neighborhoods = new Map([
  ['US:chicago', new Set(['wicker park', 'bucktown', 'logan square', 'humboldt park', 'hyde park', 'lincoln park', 'andersonville'])],
  ['JP:tokyo', new Set(['shibuya', 'shinjuku', 'roppongi', 'aoyama', 'omotesando', '渋谷', '新宿'])],
]);
const postalAliases = new Set(Object.values(postalRegions).flatMap((regions) => Object.keys(regions)).map((code) => code.toLowerCase()));
const nyState = /^(?:ny|new york)(?: \d{5}(?: \d{4})?)?$/;

// Only recognize the public locality tokens at the end of a saved address.
// The lookup corroborates names already present. It never geocodes a street,
// resolves a bare ambiguous city, or adds a missing region or country.
const stripPostal = (part: string) => part
  .replace(/^\d{4,6}\s+(?=\p{L})/u, '')
  .replace(/\s+(?:\d{4,6}(?:-\d{3,4})?|[A-Z]\d[A-Z] \d[A-Z]\d|[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})$/i, '').trim();

function countryPart(value: string) {
  const name = countryFromName(value);
  const code = countryCodes.get(normalizeLocation(name ?? value));
  return code ? { code, name: name ?? countries.of(code) ?? value } : null;
}

function regionPart(value: string, country: string) {
  const key = normalizeLocation(value);
  const postal = Object.entries(postalRegions[country] ?? {}).find(([code, name]) =>
    code.toLowerCase() === key || normalizeLocation(name) === key);
  if (postal) return { name: postal[1], code: postal[0] };
  const name = byRegion.get(country)?.get(key);
  return name ? { name, code: undefined } : undefined;
}

function broadAddress(address: string) {
  const original = address.split(/[,\n]/).map((part) => part.trim()).filter(Boolean);
  const parts = original.map(stripPostal);
  const end = parts.at(-1) ?? '';
  const knownCountry = countryPart(end);
  const beforeCountry = byCity.get(normalizeLocation(parts.at(-2) ?? '')) ?? [];
  const isRegionOfCity = knownCountry && beforeCountry.some((city) => city.country !== knownCountry.code &&
    normalizeLocation(city.region) === normalizeLocation(end)) && !beforeCountry.some((city) => city.country === knownCountry.code);
  const country = isRegionOfCity ? null : knownCountry;
  if (country) parts.pop();
  const combined = parts.at(-1)?.match(/^(.+) ([A-Z]{2,3})$/);
  if (combined && postalAliases.has(combined[2].toLowerCase())) parts.splice(-1, 1, combined[1], combined[2]);

  const last = parts.at(-1) ?? '';
  const cityBefore = parts.at(-2) ?? '';
  const cityMatches = byCity.get(normalizeLocation(cityBefore)) ?? [];
  const possible = country ? [country.code] : [...new Set(cityMatches.map((city) => city.country))];
  const matched = possible.flatMap((code) => {
    const region = regionPart(last, code);
    if (!region || (!country && !cityMatches.some((city) => city.country === code && normalizeLocation(city.region) === normalizeLocation(region.name)))) return [];
    return [{ country: code, region }];
  });
  const area = matched.length === 1 ? matched[0] : undefined;
  const context = country?.code ?? area?.country;
  const isCity = (value: string) => context && (byCity.get(normalizeLocation(value)) ?? []).some((city) =>
    city.country === context && (!area || normalizeLocation(city.region) === normalizeLocation(area.region.name)));
  const cityBesideRegion = !!area && isCity(cityBefore);
  const city = cityBesideRegion ? cityBefore : isCity(last) ? last : null;
  const cityKey = normalizeLocation(city ?? '');
  const nyCity = context === 'US' && area?.region.code === 'NY' && cityKey === 'new york';
  const explicitNYC = ['new york city', 'nyc'].includes(normalizeLocation(last));
  const preceding = parts.at(cityBesideRegion ? -3 : -2);
  const beforeCity = normalizeLocation(preceding ?? '');
  const borough = (nyCity || explicitNYC) && boroughs.has(beforeCity) ? preceding : undefined;
  const neighborhood = neighborhoods.get(`${context}:${cityKey}`)?.has(beforeCity) ? preceding : undefined;
  const countryLabel = country && [...new Set([country.name, original.at(-1)!, ...(COUNTRIES[country.name] ?? [])])];
  const labels = [...new Set([neighborhood, city, area?.region.name, country?.name].filter((label): label is string => !!label))];
  const aliases = [neighborhood, city, area?.region.name, area?.region.code, ...(countryLabel || [])].filter((label): label is string => !!label);
  return { labels, aliases, borough, nyCity };
}

export function matchesListLocation(item: ListLocation, query: string): boolean {
  const search = normalizeLocation(query);
  if (!search) return true;
  const address = item.address ?? '';
  const parts = address.split(/[,\n]/).map(normalizeLocation).filter(Boolean);
  const candidates = [...parts, parts.join(' ')];
  const broad = broadAddress(address);
  const verified = broad.aliases.map(normalizeLocation);
  const countryName = /^[A-Z]{2}$/.test(item.countryCode ?? '') ? countries.of(item.countryCode!) : undefined;
  if (countryName) verified.push(normalizeLocation(countryName));
  if (item.countryCode === 'US') verified.push('usa', 'united states of america');

  const nyContext = broad.nyCity || parts.slice(1).some((part) => nyState.test(part) || part === 'new york city' || part === 'nyc');
  const explicitBorough = parts.find((part) => boroughs.has(part));
  const zip = parts.find((part) => /^(?:ny|new york) \d{5}(?: \d{4})?$/.test(part))?.match(/\b\d{5}\b/)?.[0];
  const manhattanZip = parts.includes('new york') && zip && manhattanZips.has(zip);
  const borough = nyContext ? explicitBorough ?? (manhattanZip ? 'manhattan' : undefined) : undefined;
  if (borough || broad.nyCity || parts.some((part) => part === 'new york city' || part === 'nyc')) {
    verified.push('new york city', 'nyc');
    if (borough) verified.push(borough, boroughs.get(borough)!);
  }
  if (parts.slice(1).some((part) => /^ny \d{5}(?: \d{4})?$/.test(part)) || nyContext && parts.some((part) => part === 'ny')) {
    verified.push('new york state');
  }
  if (boroughs.has(search) && !parts.includes(search) && !verified.includes(search)) return false;
  // Short postal aliases are exact, qualified matches. "IL" in a building
  // name is not Illinois and "CA" in a Toronto address is not California.
  if (/^[a-z]{2}$/.test(search) || postalAliases.has(search)) return verified.includes(search);
  return [...verified, ...candidates].some((candidate) =>
    ` ${candidate} `.includes(` ${search} `) || candidate.startsWith(search) && search.length >= 3);
}

export function eligibleDocumentLocation(item: ListLocation): string | null {
  if (item.appleFilled?.address || !item.address) return null;
  const broad = broadAddress(item.address);
  if (broad.borough) return `${broad.borough}, New York City`;
  return broad.labels.join(', ') || null;
}
