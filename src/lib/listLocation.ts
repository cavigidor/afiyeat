import type { AppleFilled } from '@/lib/appleMaps';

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
const countries = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
// NYC Department of Finance's Manhattan ZIP map. Only use a listed ZIP with
// an explicit New York, NY locality, and never infer a neighborhood from ZIP.
const manhattanZips = new Set([
  '10001', '10002', '10003', '10004', '10005', '10006', '10007', '10009',
  '10010', '10011', '10012', '10013', '10014', '10016', '10017', '10018',
  '10019', '10020', '10021', '10022', '10023', '10024', '10025', '10026',
  '10027', '10028', '10029', '10030', '10031', '10032', '10033', '10034',
  '10035', '10036', '10037', '10038', '10039', '10040', '10044', '10128', '10280',
]);
const nyState = /^(?:ny|new york)(?: \d{5}(?: \d{4})?)?$/;

export function matchesListLocation(item: ListLocation, query: string): boolean {
  const search = normalizeLocation(query);
  if (!search) return true;
  const parts = (item.address ?? '').split(/[,\n]/).map(normalizeLocation).filter(Boolean);
  const candidates = [...parts, parts.join(' ')];
  const countryName = /^[A-Z]{2}$/.test(item.countryCode ?? '') ? countries.of(item.countryCode!) : undefined;
  if (countryName) candidates.push(normalizeLocation(countryName));
  if (parts.some((part) => ['usa', 'us', 'united states', 'united states of america'].includes(part)) || item.countryCode === 'US') {
    candidates.push('usa', 'united states', 'united states of america');
  }

  const nyContext = parts.slice(1).some((part) => nyState.test(part) || part === 'new york city' || part === 'nyc');
  const explicitBorough = parts.find((part) => boroughs.has(part));
  // Match the qualified city name for a verified borough, without treating
  // every New York City address as Manhattan or every Richmond as Staten Island.
  const zip = parts.find((part) => /^(?:ny|new york) \d{5}(?: \d{4})?$/.test(part))?.match(/\b\d{5}\b/)?.[0];
  const manhattanZip = parts.includes('new york') && zip && manhattanZips.has(zip);
  const borough = nyContext ? explicitBorough ?? (manhattanZip ? 'manhattan' : undefined) : undefined;
  if (borough || parts.some((part) => part === 'new york city' || part === 'nyc')) {
    candidates.push('new york city', 'nyc');
    if (borough) candidates.push(borough, boroughs.get(borough)!);
  }
  if (parts.slice(1).some((part) => /^ny \d{5}(?: \d{4})?$/.test(part)) || nyContext && parts.some((part) => part === 'ny')) {
    candidates.push('new york state');
  }
  if (boroughs.has(search) && !parts.includes(search) && !candidates.includes(search)) return false;
  return candidates.some((candidate) => ` ${candidate} `.includes(` ${search} `) || candidate.startsWith(search) && search.length >= 3);
}

// Only include a broad, explicitly saved locality by default. Provider
// resolutions and street-level free text never enter a shared document.
export function eligibleDocumentLocation(item: ListLocation): string | null {
  if (item.appleFilled?.address || !item.address) return null;
  const parts = item.address.split(/[,\n]/).map(normalizeLocation);
  const borough = parts.find((part) => boroughs.has(part));
  if (borough && parts.slice(1).some((part) => nyState.test(part) || part === 'new york city' || part === 'nyc')) {
    const name = borough.replace(/\b\w/g, (letter) => letter.toUpperCase());
    return `${name}, New York City`;
  }
  return null;
}
