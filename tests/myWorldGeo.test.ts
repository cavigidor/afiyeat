/**
 * CP22A geographic accuracy: the baked Natural Earth country-ID texture, the country table and the mapping
 * from the app's country names. Real coordinates are looked up in the same texture the globe paints and
 * picks with, so these are the countries a tap or a highlight actually hits.
 */
import { readFileSync } from 'node:fs';
import { decode } from 'fast-png';
import { describe, expect, it } from 'vitest';
import { angleBetween, decodeBorders, idAt, lonLatToPixel, lonLatToVec, TINY_PX, vecToLonLat, type CountryAtlas } from '@/components/globe/geo';
import { APP_COUNTRY_A3 } from '@/lib/globe/countryCodes';
import { COUNTRIES } from '@/lib/achievements/normalize';
import { searchPlaces } from '@/components/globe/places';

const DIR = 'src/components/globe/assets';
const atlas = JSON.parse(readFileSync(`${DIR}/countries.json`, 'utf8')) as CountryAtlas;
const png = decode(readFileSync(`${DIR}/countries.png`));
const ids = new Uint16Array(png.width * png.height);
for (let i = 0, j = 0; i < ids.length; i += 1, j += png.channels) ids[i] = png.data[j] | (png.data[j + 1] << 8);
const byId = new Map(atlas.countries.map((c) => [c.id, c]));
const at = (lon: number, lat: number) => byId.get(idAt(ids, png.width, png.height, lon, lat))?.a3 ?? null;

describe('country table', () => {
  it('ids are unique, 1..N, fit the 512-entry palette, and every country has pixels', () => {
    const list = atlas.countries.map((c) => c.id).sort((a, b) => a - b);
    expect(list).toEqual(list.map((_, i) => i + 1));
    expect(list.length).toBeLessThan(512);
    expect(new Set(atlas.countries.map((c) => c.a3)).size).toBe(atlas.countries.length);
    expect(png.width).toBe(4096);
    expect(png.height).toBe(2048);
    const seen = new Set(ids);
    for (const c of atlas.countries) expect(seen.has(c.id), c.name).toBe(true);
  });

  it('every country Afiyeat recognises maps to exactly one globe country', () => {
    const names = Object.keys(COUNTRIES);
    expect(Object.keys(APP_COUNTRY_A3).sort()).toEqual(names.sort());
    const a3s = Object.values(APP_COUNTRY_A3);
    expect(new Set(a3s).size).toBe(a3s.length);
    const known = new Set(atlas.countries.map((c) => c.a3));
    for (const a3 of a3s) expect(known.has(a3), a3).toBe(true);
  });
});

describe('boundaries and selection (real coordinates)', () => {
  const CASES: Array<[string, number, number, string | null]> = [
    ['Paris', 2.35, 48.86, 'FRA'], ['Rome', 12.5, 41.89, 'ITA'], ['Berlin', 13.4, 52.52, 'DEU'], ['Madrid', -3.7, 40.42, 'ESP'],
    ['Lisbon', -9.14, 38.72, 'PRT'], ['Istanbul (Asian side)', 29.1, 41.0, 'TUR'], ['Cairo', 31.24, 30.04, 'EGY'],
    ['Addis Ababa', 38.75, 9.03, 'ETH'], ['Nairobi', 36.82, -1.29, 'KEN'], ['Cape Town', 18.42, -33.92, 'ZAF'],
    ['Maseru (Lesotho, enclave)', 27.48, -29.31, 'LSO'], ['Delhi', 77.21, 28.61, 'IND'], ['Kathmandu', 85.32, 27.71, 'NPL'],
    ['Beijing', 116.4, 39.9, 'CHN'], ['Seoul', 126.98, 37.57, 'KOR'], ['Bogotá', -74.07, 4.71, 'COL'], ['Lima', -77.04, -12.05, 'PER'],
    ['São Paulo', -46.63, -23.55, 'BRA'], ['Mexico City', -99.13, 19.43, 'MEX'], ['Chicago', -87.63, 41.88, 'USA'],
    ['Toronto', -79.38, 43.65, 'CAN'], ['Reykjavík', -21.94, 64.15, 'ISL'],
    ['Open Atlantic', -30, 0, null], ['South Pacific', -140, -30, null],
  ];
  it.each(CASES)('%s', (_, lon, lat, a3) => expect(at(lon, lat)).toBe(a3));

  it('countries made of many islands, and parts far from the mainland, belong to the right country', () => {
    const parts: Array<[string, number, number]> = [
      ['JPN', 141.35, 43.06], ['JPN', 139.69, 35.69], ['JPN', 127.68, 26.21], // Hokkaido, Honshu, Okinawa
      ['IDN', 115.19, -8.41], ['IDN', 98.67, 3.6], ['IDN', 140.7, -2.53], // Bali, Sumatra, Papua
      ['PHL', 120.98, 14.6], ['PHL', 125.6, 7.07], // Luzon, Mindanao
      ['FJI', 178.44, -18.14], ['FJI', 179.33, -16.58], ['FJI', -178.82, -18.23], // both sides of 180°
      ['RUS', -175.0, 65.6], ['RUS', 20.5, 54.7], // Chukotka east of 180°, Kaliningrad
      ['USA', -157.86, 21.31], ['USA', -149.9, 61.22], // Honolulu, Anchorage
      ['ITA', 13.36, 38.12], ['ITA', 9.11, 39.22], ['FRA', 9.15, 42.15], // Sicily, Sardinia, Corsica
      ['FRA', -52.33, 4.94], ['ESP', -15.43, 28.1], ['NOR', 15.65, 78.22], // French Guiana, Gran Canaria, Svalbard
      ['ECU', -90.4, -0.7], ['TZA', 39.2, -6.16], ['AUS', 147.3, -42.88], ['NZL', 168.66, -45.03], ['CHL', -72.9, -51.7],
      ['GRC', 25.43, 36.41], ['GBR', -6.2, 57.4], ['DNK', 10.4, 55.4], // Santorini, Skye, Funen
    ];
    for (const [a3, lon, lat] of parts) expect(at(lon, lat), `${a3} ${lon},${lat}`).toBe(a3);
  });

  it('very small countries keep their own pixels (and are flagged for markers and search)', () => {
    expect(at(12.4534, 41.9029)).toBe('VAT');
    expect(at(7.4246, 43.7384)).toBe('MCO');
    expect(at(12.4578, 43.9424)).toBe('SMR');
    expect(at(103.82, 1.35)).toBe('SGP');
    expect(at(14.51, 35.9)).toBe('MLT');
    const tiny = atlas.countries.filter((c) => c.px < TINY_PX).map((c) => c.a3);
    expect(tiny).toEqual(expect.arrayContaining(['VAT', 'MCO', 'SMR', 'LIE', 'AND', 'MLT', 'SGP', 'NRU', 'TUV', 'BHR']));
    for (const q of ['vatican', 'holy see', 'monaco', 'nauru', 'tuvalu', 'maldives', 'sao tome', 'türkiye', 'turkey', 'usa', 'ivory coast']) {
      expect(searchPlaces(q)[0], q).toBeTruthy();
    }
    expect(searchPlaces('holy see')[0].a3).toBe('VAT');
    expect(searchPlaces('turkey')[0].name).toBe('Türkiye');
    expect(searchPlaces('usa')[0].a3).toBe('USA');
  });
});

describe('sphere mapping', () => {
  it('lon/lat ↔ sphere ↔ texture pixel agree everywhere', () => {
    for (const [lon, lat] of [[0, 0], [12.5, 41.9], [-179.9, -16], [179.9, 65], [-75, -45], [139.7, 35.7]]) {
      const [x, y, z] = lonLatToVec(lon, lat);
      const [lon2, lat2] = vecToLonLat(x, y, z);
      expect(angleBetween(lon, lat, lon2, lat2)).toBeLessThan(1e-6);
    }
    expect(lonLatToPixel(-180, 90, 4096, 2048)).toEqual([0, 0]);
    expect(lonLatToPixel(179.999, -89.999, 4096, 2048)).toEqual([4095, 2047]);
    // Three's SphereGeometry: u = 0.5 (lon 0) is +x, the north pole is +y.
    expect(lonLatToVec(0, 0).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0]);
    expect(lonLatToVec(0, 90)[1]).toBeCloseTo(1);
  });

  it('borders decode to valid coordinates', () => {
    const buf = readFileSync(`${DIR}/borders.bin`);
    const ll = decodeBorders(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(ll.length % 4).toBe(0);
    expect(ll.length / 4).toBeGreaterThan(10000);
    for (let i = 0; i < ll.length; i += 2) {
      expect(Math.abs(ll[i])).toBeLessThanOrEqual(180);
      expect(Math.abs(ll[i + 1])).toBeLessThanOrEqual(90);
    }
  });
});
