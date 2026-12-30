/**
 * CP26: geography from Natural Earth and the curated definitions; reading saved values; and autofill that
 * prefers saying nothing to saying something wrong.
 */
import { describe, expect, it } from 'vitest';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, fold, type Admin1Data } from '@/lib/geo/catalog';
import { resolvePlace, searchPlaces, suggestPlace } from '@/lib/geo/classify';
import { AREAS, GROUPS, REGIONAL_CUISINES, TRAVEL_AREAS, WINE_NAMES } from '@/lib/geo/curated';
import { APP_COUNTRY_A3 } from '@/lib/globe/countryCodes';

const cat = buildCatalog(admin1 as unknown as Admin1Data);
const label = (p: { label: string } | null | undefined) => p?.label ?? null;
const suggest = (preset: string, name: string, values: Record<string, unknown> = {}) => label(suggestPlace(cat, { preset, name, values })?.place);

describe('catalog', () => {
  it('has every country, subdivision, region, wine and coffee region and multi-country region, with unique labels', () => {
    const kinds = (k: string) => cat.places.filter((p) => p.kind === k).length;
    expect(kinds('country')).toBe(Object.keys(APP_COUNTRY_A3).length);
    expect(kinds('subdivision')).toBeGreaterThan(4400);
    expect(kinds('group')).toBe(GROUPS.length);
    expect(kinds('wine') + kinds('coffee')).toBe(AREAS.length);
    const labels = cat.places.map((p) => fold(p.label));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('every curated reference exists, every drawn area is drawn by real subdivisions, and groups use known countries', () => {
    for (const id of [...Object.values(REGIONAL_CUISINES), ...Object.values(WINE_NAMES), ...Object.values(TRAVEL_AREAS)]) expect(cat.byId.get(id), id).toBeTruthy();
    for (const a of AREAS) {
      const p = cat.byId.get(`area:${a.id}`)!;
      expect(p.admin.length > 0, a.id).toBe(a.areas.length > 0);
      expect(p.noBoundary).toBe(a.areas.length === 0);
    }
    for (const g of GROUPS) for (const c of g.countries) expect(APP_COUNTRY_A3[c], `${g.id}: ${c}`).toBeTruthy();
  });

  it('Tuscany is its ten provinces only; Bordeaux is Gironde; California is the state; Yirgacheffe is its own district', () => {
    const tus = cat.byId.get('reg:ITA:Toscana')!;
    expect(tus.label).toBe('Tuscany, Italy');
    expect(tus.admin).toHaveLength(10);
    expect(tus.countries).toEqual([]);
    expect(cat.byId.get('area:bordeaux')!.admin).toEqual([cat.byId.get('adm:FR-33')!.admin[0]]);
    expect(cat.byId.get('adm:US-CA')!.label).toBe('California, United States');
    const yirga = cat.byId.get('area:yirgacheffe')!;
    expect(yirga.admin).toHaveLength(1);
    // The district is drawn over its region's pixels; the region covers it, so neither leaves a hole.
    expect(cat.byId.get('adm:ET-SN')!.admin).toContain(yirga.admin[0]);
  });
});

describe('reading saved values', () => {
  it('reads the selector’s labels and the free text saved before CP26', () => {
    expect(label(resolvePlace(cat, 'Tuscany, Italy'))).toBe('Tuscany, Italy');
    expect(label(resolvePlace(cat, 'Italian', 'cuisine'))).toBe('Italy');
    expect(label(resolvePlace(cat, 'Turkish food', 'cuisine'))).toBe('Türkiye');
    expect(label(resolvePlace(cat, 'Middle Eastern', 'cuisine'))).toBe('Middle East');
    expect(label(resolvePlace(cat, 'Sichuan', 'cuisine'))).toBe('Sichuan, China');
    expect(label(resolvePlace(cat, 'Ethiopia Yirgacheffe', 'coffee'))).toBe('Yirgacheffe, Ethiopia');
    expect(label(resolvePlace(cat, 'Colombia', 'coffee'))).toBe('Colombia');
    expect(label(resolvePlace(cat, 'Rioja', 'wine'))).toBe('Rioja, Spain');
    expect(label(resolvePlace(cat, 'Napa Valley', 'wine'))).toBe('Napa Valley, United States');
    expect(label(resolvePlace(cat, 'Kyoto, Japan', 'travel'))).toMatch(/Japan$/);
    expect(label(resolvePlace(cat, 'Georgia'))).toBe('Georgia');
    expect(label(resolvePlace(cat, 'Georgia, USA'))).toBe('Georgia, United States');
    expect(label(resolvePlace(cat, 'Scotland', 'travel'))).toBe('Scotland, United Kingdom');
  });

  it('says nothing for styles, mixes and ambiguous names', () => {
    for (const [v, f] of [['Asian', 'cuisine'], ['Japanese fusion', 'cuisine'], ['Latin', 'cuisine'], ['Ethiopia & Kenya', 'coffee'], ['House blend', 'coffee'], ['Punjab', 'travel'], ['', 'travel']] as const) {
      expect(resolvePlace(cat, v, f), v).toBeNull();
    }
  });
});

describe('autofill', () => {
  it('the brief’s examples', () => {
    expect(suggest('wines', 'Sassicaia')).toBe('Tuscany, Italy');
    expect(suggest('wines', 'Château Margaux')).toBe('Bordeaux, France');
    expect(suggest('coffee_beans', 'Ethiopia Yirgacheffe')).toBe('Yirgacheffe, Ethiopia');
    expect(suggest('coffee_beans', 'Colombian coffee')).toBe('Colombia');
    expect(suggest('restaurants', 'Anatolia Turkish Grill')).toBe('Türkiye');
    expect(suggest('restaurants', 'Zaytoon Middle Eastern Kitchen')).toBe('Middle East');
    expect(suggest('travel', 'Amalfi Coast')).toBe('Campania, Italy');
    expect(suggest('wines', 'Pinot Noir')).toBeNull();
  });

  it('never overwrites a value, never reads a roaster, address or grape, and leaves conflicts alone', () => {
    expect(suggest('wines', 'Sassicaia', { c_region: 'Bolgheri' })).toBeNull();
    expect(suggest('coffee_beans', 'Morning Roast', { c_roaster: 'Colombia Coffee Roasters, Bogotá' })).toBeNull();
    expect(suggest('wines', 'Cabernet Sauvignon', { c_grapes: ['Cabernet Sauvignon'] })).toBeNull();
    expect(suggest('coffee_beans', 'Ethiopia and Kenya blend')).toBeNull();
    expect(suggest('restaurants', 'Italian & Japanese Bistro')).toBeNull();
    expect(suggest('restaurants', 'Paris Baguette')).toBeNull(); // a city in a name is not a cuisine
    expect(suggest('restaurants', 'American Diner')).toBeNull(); // too generic in a name
    expect(suggest('movies', 'Roman Holiday')).toBeNull();
  });

  it('uses the producer and label when the name says nothing', () => {
    expect(suggest('wines', 'Grand Vin 2015', { c_producer: 'Château Margaux' })).toBe('Bordeaux, France');
    expect(suggest('wines', 'Cuvée X', { c_wine_name: 'Barolo Riserva' })).toBe('Piedmont, Italy');
  });

  it('travel names: places named outright, and the most specific of agreeing places', () => {
    expect(suggest('travel', 'Tuscany')).toBe('Tuscany, Italy');
    expect(suggest('travel', 'California')).toBe('California, United States');
    expect(suggest('travel', 'Road trip in Tuscany, Italy')).toBe('Tuscany, Italy');
    expect(suggest('travel', 'Weekend away')).toBeNull();
  });
});

describe('search', () => {
  it('finds subdivisions and regions by their own names, without the country first', () => {
    expect(searchPlaces(cat, 'tusc').map((p) => p.label)[0]).toBe('Tuscany, Italy');
    expect(searchPlaces(cat, 'yirga', 'coffee')[0].label).toBe('Yirgacheffe, Ethiopia');
    expect(searchPlaces(cat, 'middle')[0].label).toBe('Middle East');
    expect(searchPlaces(cat, 'bordeaux', 'wine')[0].label).toBe('Bordeaux, France');
    expect(searchPlaces(cat, 'türk')[0].label).toBe('Türkiye');
  });
});

describe('coffee names that describe a roast, process or drink', () => {
  it('are not origins', () => {
    for (const n of ['Decaf Swiss Water', 'French Roast', 'Italian Roast Espresso', 'Turkish Coffee', 'Vienna Roast', 'Spanish Latte Blend']) {
      expect(suggest('coffee_beans', n), n).toBeNull();
    }
    expect(suggest('coffee_beans', 'Kenya AA Nyeri')).toBe('Nyeri, Kenya');
    expect(suggest('coffee_beans', 'Sumatra Mandheling')).toBe('Sumatra, Indonesia');
  });
});

describe('CP26 correction: an unidentified subregion is never the whole country', () => {
  const travel = (v: string) => label(resolvePlace(cat, v, 'travel'));
  it('"Somewhere, Country" with an unknown or ambiguous somewhere stays unresolved, in every field', () => {
    expect(travel('Hidden village, Italy')).toBeNull();
    expect(label(resolvePlace(cat, 'Hidden village, Italy', 'wine'))).toBeNull();
    expect(label(resolvePlace(cat, 'Unknown estate, France', 'wine'))).toBeNull();
    expect(label(resolvePlace(cat, 'Some farm, Ethiopia', 'coffee'))).toBeNull();
    expect(travel('Paktiya, Afghanistan')).toBeNull(); // two subdivisions share the name
    expect(travel('Kenya, Ethiopia')).toBeNull(); // another country is not a place in Ethiopia
    expect(suggest('travel', 'Hidden village, Italy')).toBeNull(); // no suggestion of all of Italy
  });

  it('explicit countries and valid regions are unchanged', () => {
    expect(travel('Italy')).toBe('Italy');
    expect(travel('Tuscany, Italy')).toBe('Tuscany, Italy');
    expect(travel('Road trip in Tuscany, Italy')).toBe('Tuscany, Italy');
    expect(travel('Georgia, USA')).toBe('Georgia, United States');
    expect(label(resolvePlace(cat, 'Bordeaux, France', 'wine'))).toBe('Bordeaux, France');
    expect(suggest('travel', 'Amalfi Coast')).toBe('Campania, Italy');
  });
});
