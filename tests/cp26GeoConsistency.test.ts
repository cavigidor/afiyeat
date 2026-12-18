/**
 * CP26.1: one geographic classification. Whatever the place selector can save, My Passport, the badges and
 * My World give it the same country (or none), each in its own meaning: where you went, where the food is
 * from, where the coffee grew, where the wine was made. A multi-country region never counts as a country.
 */
import { describe, expect, it } from 'vitest';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '@/lib/geo/catalog';
import { resolvePlace, type GeoField } from '@/lib/geo/classify';
import { COUNTRIES, coffeeOrigin, cuisineCountry, isMultiCountryRegion, travelCountry } from '@/lib/achievements/normalize';
import { computeGeoWorld } from '@/lib/globe/geoWorld';
import { computePassport } from '@/lib/achievements/passport';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { syntheticWorldData } from '@/demo/globePreview/syntheticWorld';

const cat = buildCatalog(admin1 as unknown as Admin1Data);
const READERS: [GeoField, (v: unknown) => string | null][] = [
  ['travel', travelCountry], ['cuisine', cuisineCountry], ['coffee', coffeeOrigin], ['wine', travelCountry],
];

describe('every place the selector can save', () => {
  it.each(READERS)('%s: the Passport reader and the catalog give the same country (territories and multi-country regions none)', (field, read) => {
    const differ: string[] = [];
    for (const p of cat.places) {
      const r = resolvePlace(cat, p.label, field);
      const want = r && r.kind !== 'group' && r.country && r.country in COUNTRIES ? r.country : null;
      if (read(p.label) !== want) differ.push(`${p.label}: ${read(p.label)} vs ${want}`);
    }
    expect(differ).toEqual([]);
  });

  it('every multi-country region is recognised as one, and none is a country', () => {
    for (const g of cat.places.filter((p) => p.kind === 'group')) {
      expect(isMultiCountryRegion(g.label), g.label).toBe(true);
      for (const [, read] of READERS) expect(read(g.label), g.label).toBeNull();
    }
  });

  it('keeps the older free-text rules', () => {
    expect(cuisineCountry('Italian')).toBe('Italy');
    expect(cuisineCountry('Asian fusion')).toBeNull();
    expect(cuisineCountry('Central African Republic')).toBe('Central African Republic');
    expect(coffeeOrigin('Ethiopia Guji')).toBe('Ethiopia');
    expect(coffeeOrigin('Kenya, Ethiopia')).toBeNull(); // two countries: a blend
    expect(coffeeOrigin('House blend, Colombia')).toBeNull();
    expect(coffeeOrigin('American Samoa')).toBeNull();
    expect(travelCountry('Georgia, USA')).toBe('United States');
    expect(travelCountry('Luxembourg, Belgium')).toBe('Belgium');
  });
});

describe('multi-country regions never inflate countries visited', () => {
  const base = syntheticWorldData('regional');
  const travelList = base.lists.find((l) => l.id === 'syn-travel')!;
  const doneStatus = base.statuses.find((s) => s.list_id === travelList.id && /visit/i.test(s.name ?? ''))!;
  const withGroups: AchievementData = {
    ...base,
    items: [
      ...base.items,
      ...['Scandinavia', 'Middle East', 'Southeast Asia'].map((v, i) => ({ ...base.items.find((x) => x.list_id === travelList.id)!, id: `grp-${i}`, name: `Tour ${i}`, status_id: doneStatus.id })),
    ],
    values: { ...(base.values ?? {}), 'grp-0': { c_country: 'Scandinavia' }, 'grp-1': { c_country: 'Middle East' }, 'grp-2': { c_country: 'Southeast Asia' } },
  };

  it('Passport, badges and My World all still count the same four countries, and say the three added are regional', () => {
    const b = computePassport(base).countriesVisited;
    const before = b.countries;
    const p = computePassport(withGroups);
    expect(p.countriesVisited.countries).toEqual(before);
    expect(p.countriesVisited.regional).toBe((b.regional ?? 0) + 3);
    expect(p.countriesVisited.unclear).toBe(0);
    const g = computeGeoWorld(withGroups, cat);
    expect(g.travel.all.count).toBe(before.length);
    expect(g.travel.all.countryNames).toEqual([...before].sort());
    expect(g.travel.all.regional).toBe((b.regional ?? 0) + 3);
    // Shaded as the regions they are (whole member countries), while the count stays put.
    expect(g.travel.all.countries).toEqual(expect.arrayContaining(['SWE', 'NOR', 'DNK']));
    expect(computeAchievements(withGroups).badges.find((b) => b.badge.metric === 'countriesVisited')!.count).toBe(before.length);
  });
});
