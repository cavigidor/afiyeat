/**
 * CP26: My World by place. Each category has its own geography and each list its own view; regions shade
 * only themselves; multi-country regions shade their countries without counting as visits; wishlist items
 * are never highlighted; and badges and totals stay exactly as before.
 */
import { describe, expect, it } from 'vitest';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '@/lib/geo/catalog';
import { computeGeoWorld, placeAt } from '@/lib/globe/geoWorld';
import { syntheticWorldData } from '@/demo/globePreview/syntheticWorld';
import { computeAchievements } from '@/lib/achievements/compute';
import { computePassport } from '@/lib/achievements/passport';

const cat = buildCatalog(admin1 as unknown as Admin1Data);
const data = syntheticWorldData('regional');
const geo = computeGeoWorld(data, cat);
const ids = (place: string) => cat.byId.get(place)!.admin;
const labels = (xs: { label: string }[]) => xs.map((p) => p.label).sort();

describe('regions shade only themselves', () => {
  it('Wines: Tuscany is Tuscany, Bordeaux is Gironde, Napa has no boundary and is said to have none', () => {
    const v = geo.wines.all;
    expect(labels(v.completed)).toEqual(['Bordeaux, France', 'Burgundy, France', 'Napa Valley, United States', 'Rioja, Spain', 'Tuscany, Italy']);
    expect(v.countries).toEqual([]); // no whole country is shaded for a region
    expect(v.admin).toEqual(expect.arrayContaining(ids('reg:ITA:Toscana')));
    expect(v.admin).not.toEqual(expect.arrayContaining(ids('adm:IT-RM'))); // Rome's province is not in Tuscany
    expect(v.admin).toEqual(expect.arrayContaining(ids('adm:FR-33')));
    expect(labels(v.unshaded)).toEqual(['Napa Valley, United States']);
    expect(v.count).toBe(5);
    expect(v.missing).toBe(1); // "House Pinot Noir" has no region: not guessed
  });

  it('Cuisines: the Middle East shades its defined countries as one cuisine; Tuscan food shades Tuscany', () => {
    const v = geo.cuisines.all;
    const me = cat.byId.get('group:middle-east')!;
    expect(v.countries).toEqual(expect.arrayContaining(me.countries));
    expect(v.admin).toEqual(expect.arrayContaining(ids('reg:ITA:Toscana')));
    expect(labels(v.completed)).toContain('Middle East');
    expect(v.count).toBe(v.completed.length); // places explored, each once
    // Saved only: never highlighted.
    expect(v.places.get('group:levant')!.completed).toEqual([]);
    expect(labels(v.completed)).not.toContain('Levant');
  });

  it('Travel counts countries you went to: a region counts its country, a multi-country region none', () => {
    const v = geo.travel.all;
    expect(v.count).toBe(4); // Italy (Tuscany, Campania), United States (California), Japan, Portugal
    expect(v.regions).toBe(3);
    expect(v.admin).toEqual(expect.arrayContaining(ids('adm:US-CA')));
    expect(v.countries).not.toContain('USA'); // California, not the United States
    expect(v.countries).not.toContain('ITA');
    expect(v.countries).toEqual(expect.arrayContaining(['JPN', 'PRT', 'DNK', 'NOR', 'SWE']));
    expect(v.places.get('adm:ID-BA')!.completed).toEqual([]); // Bali: planned, not visited
  });
});

describe('separate views', () => {
  it('the same place in three categories appears in each, independently', () => {
    for (const c of ['travel', 'cuisines', 'wines'] as const) expect(geo[c].all.places.has('reg:ITA:Toscana'), c).toBe(true);
    expect(geo.coffee.all.places.has('reg:ITA:Toscana')).toBe(false);
  });

  it('each list has its own view', () => {
    const lists = geo.wines.lists.map((l) => l.name);
    expect(lists).toEqual(['Cellar (synthetic)', 'Wish list (synthetic)']);
    const wish = geo.wines.lists.find((l) => l.name.startsWith('Wish'))!.view;
    expect(labels(wish.completed)).toEqual(['Burgundy, France']);
    const cellar = geo.wines.lists.find((l) => l.name.startsWith('Cellar'))!.view;
    expect(labels(cellar.completed)).not.toContain('Burgundy, France');
    expect(geo.cuisines.lists.map((l) => l.name)).toEqual(['Date nights (synthetic)', 'Restaurants (synthetic)']);
  });

  it('a tap finds the most specific place shown there', () => {
    const v = geo.cuisines.all;
    expect(placeAt(v, 'ITA', ids('adm:IT-FI')[0])!.place.label).toBe('Tuscany, Italy');
    expect(placeAt(v, 'ITA', ids('adm:IT-RM')[0])!.place.label).toBe('Italy');
    expect(placeAt(v, 'JOR', 0)!.place.label).toBe('Middle East');
    expect(placeAt(v, 'BRA', 0)).toBeNull();
  });
});

describe('edits and deletions', () => {
  it('changing, clearing and deleting update the view', () => {
    const d = structuredClone(data);
    const sass = d.items.find((i) => i.name === 'Sassicaia 2019')!;
    d.values![sass.id] = { c_region: 'Bordeaux, France' };
    let v = computeGeoWorld(d, cat).wines.all;
    expect(v.places.get('area:bordeaux')!.completed.map((e) => e.name).sort()).toEqual(['Château Margaux 2015', 'Sassicaia 2019']);
    expect(v.places.has('reg:ITA:Toscana')).toBe(false);
    d.values![sass.id] = {};
    v = computeGeoWorld(d, cat).wines.all;
    expect(v.missing).toBe(2);
    d.items = d.items.filter((i) => i.name !== 'Château Margaux 2015');
    v = computeGeoWorld(d, cat).wines.all;
    expect(v.places.has('area:bordeaux')).toBe(false);
  });
});

describe('badges and totals are unchanged', () => {
  it('My Passport, badges and My World classify alike: a regional cuisine counts its country, a multi-country region none', () => {
    const p = computePassport(data);
    expect(p.countriesVisited.countries.sort()).toEqual(['Italy', 'Japan', 'Portugal', 'United States']);
    // CP26.1: "Tuscany, Italy" is Italian cuisine (Italy) and "Sichuan, China" Chinese; the Middle East is a
    // multi-country region - counted as regional, never as a country, and no longer reported as unclear.
    expect(p.cuisines.countries.sort()).toEqual(['China', 'Italy', 'Japan', 'Türkiye']);
    expect(p.cuisines.unclear).toBe(0);
    expect(p.cuisines.regional).toBe(1);
    // My World's numbers are the same, from the same rule on the same records.
    expect(geo.travel.all.count).toBe(p.countriesVisited.countries.length);
    expect(geo.travel.all.countryNames).toEqual(p.countriesVisited.countries.sort());
    expect(geo.cuisines.all.countryNames).toEqual(p.cuisines.countries.sort());
    expect(geo.coffee.all.countryNames).toEqual(p.coffeeOrigins.countries.sort());
    expect(geo.cuisines.all.regional).toBe(1);
    // And the badges count the same countries.
    const a = computeAchievements(data);
    for (const [metric, stat] of [['countriesVisited', p.countriesVisited], ['cuisineCountries', p.cuisines], ['coffeeOrigins', p.coffeeOrigins]] as const) {
      const b = a.badges.find((x) => x.badge.metric === metric)!;
      expect(b.count, metric).toBe(stat.countries.length);
    }
    // Wines never count toward the completed totals.
    const wines = p.breakdown.find((b) => b.preset === 'wines')!;
    expect(wines.countsTowardTotals).toBe(false);
    expect(computeAchievements(data).badges.length).toBeGreaterThan(0);
  });
});

describe('CP26 correction: an unresolved region is not shaded as its country', () => {
  it('"Hidden village, Italy" on a visited trip: Italy is not shaded, the item is unclear for the map', () => {
    const base = syntheticWorldData('substantial');
    const travelList = base.lists.find((l) => l.id === 'syn-travel')!;
    const done = base.statuses.find((s) => s.list_id === travelList.id && /visit/i.test(s.name ?? ''))!;
    const template = base.items.find((x) => x.list_id === travelList.id)!;
    const only: typeof base = { ...base, items: [{ ...template, id: 'hv', name: 'Hidden village', status_id: done.id }], values: { hv: { c_country: 'Hidden village, Italy' } } };
    const v = computeGeoWorld(only, cat).travel.all;
    expect(v.countries).not.toContain('ITA');
    expect(v.admin).toEqual([]);
    expect(v.completed).toEqual([]);
    expect(v.unclear).toBe(1);
  });
});
