/**
 * CP27: reading Google Takeout "Saved" lists on the phone, with synthetic fixtures only. The documented Saved
 * schema (Data Portability saved.collections): a description line and a blank line, then title, note, URL,
 * tags, comment. Only Saved-list CSVs inside the archive are decompressed and read; everything else is left
 * untouched; malformed, oversized and unrelated files are refused or skipped, never guessed at.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { LIMITS, parseCsv, parseSavedCsv, readPastedLinks, readSavedCsvFile, readTakeoutZip, TakeoutError } from '@/lib/googleMaps/takeout';

const gid = (n: number) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const place = (name: string, extra = '') => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}${extra}`;
const csv = (rows: string[][], description = 'My places') =>
  `${description}\n\nTitle,Note,URL,Tags,Comment\n${rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')}\n`;

const WANT = csv([
  ['Aba', 'Rooftop, book ahead', place('Aba', `&query_place_id=${gid(1)}`), '', ''],
  ['Monteverde', '', 'https://www.google.com/maps/place/Monteverde/@41.88,-87.65,17z', '', 'pasta'],
  ['Café de Flore', 'Le "vrai" café', place('Café de Flore, Paris'), '', ''],
  ['', '', place('Kasama'), '', ''],
  ['A shoe', '', 'https://www.google.com/shopping/product/123', '', ''],
], 'Places I want to try');

describe('one Saved list (CSV)', () => {
  it('reads names, notes, links and documented Place IDs; non-places are counted, not imported', () => {
    const list = parseSavedCsv(WANT, 'Want to go')!;
    expect(list.name).toBe('Want to go');
    expect(list.description).toBe('Places I want to try');
    expect(list.notPlaces).toBe(1);
    expect(list.places.map((p) => p.name)).toEqual(['Aba', 'Monteverde', 'Café de Flore', 'Kasama']);
    expect(list.places[0]).toMatchObject({ listName: 'Want to go', note: 'Rooftop, book ahead', googlePlaceId: gid(1) });
    expect(list.places[0].link).toContain('query_place_id=');
    // A /place/ URL carries no documented Place ID: none is made up.
    expect(list.places[1]).toMatchObject({ googlePlaceId: null, note: 'pasta' });
    expect(list.places[2].note).toBe('Le "vrai" café');
    // An untitled row takes the name its documented link states.
    expect(list.places[3].name).toBe('Kasama');
  });

  it('a header-only list is a list with no places; a CSV that isn\'t a Saved list is refused', () => {
    expect(parseSavedCsv('Title,Note,URL,Tags,Comment\n', 'Empty')!.places).toEqual([]);
    expect(parseSavedCsv('Date,Amount,Merchant\n2026-01-01,4.50,Coffee\n', 'Bank')).toBeNull();
    expect(() => readSavedCsvFile('name,email\nA,a@example.com\n', 'contacts.csv')).toThrow(TakeoutError);
  });

  it('header case, BOM and CRLF line endings', () => {
    const text = `\uFEFFTITLE,NOTE,URL\r\nAba,,${place('Aba')}\r\n`;
    expect(parseSavedCsv(text, 'X')!.places.map((p) => p.name)).toEqual(['Aba']);
  });

  it('malformed CSV (an unterminated quote) is refused, not half-read', () => {
    expect(() => parseCsv('Title,Note,URL\n"Aba,oops\n')).toThrow();
    expect(() => readSavedCsvFile('Title,Note,URL\n"Aba,oops\n', 'Bad.csv')).toThrow();
  });

  it('long names and notes are cut to the limits; control characters are dropped', () => {
    const list = parseSavedCsv(csv([['A'.repeat(500) + '\u0000', 'n'.repeat(5000), place('A'), '', '']]), 'L')!;
    expect(list.places[0].name).toHaveLength(LIMITS.nameChars);
    expect(list.places[0].note!.length).toBeLessThanOrEqual(LIMITS.noteChars);
    expect(list.places[0].name).not.toContain('\u0000');
  });

  it('special and international characters survive', () => {
    const names = ['すきやばし次郎', 'مطعم الأمير', 'Ресторан «Пушкин»', 'Taquería #1, "El Güero"', '🍜 Ramen & Gyoza'];
    const list = parseSavedCsv(csv(names.map((n) => [n, '', place(n), '', ''])), 'World')!;
    expect(list.places.map((p) => p.name)).toEqual(names);
  });
});

describe('a Takeout archive (.zip)', () => {
  const zip = (files: Record<string, string | Uint8Array>) =>
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])));

  it('several lists at once, sorted by name; other products\' data is never read', async () => {
    const res = await readTakeoutZip(zip({
      'Takeout/Saved/Want to go.csv': WANT,
      'Takeout/Saved/Favorites.csv': csv([['Kasama', '', place('Kasama'), '', '']]),
      'Takeout/Saved/Travel plans.csv': csv([['Louvre', '', place('Louvre, Paris'), '', '']]),
      'Takeout/Mail/All mail.mbox': 'From: someone\nSubject: private\n',
      'Takeout/Contacts/All Contacts.csv': 'Name,E-mail 1 - Value\nA,a@example.com\n',
      'Takeout/archive_browser.html': '<html></html>',
    }));
    expect(res.lists.map((l) => [l.name, l.places.length])).toEqual([['Favorites', 1], ['Travel plans', 1], ['Want to go', 4]]);
    expect(res.skippedFiles).toBe(1); // the contacts CSV: header checked, refused, nothing kept
    expect(JSON.stringify(res)).not.toContain('a@example.com');
    expect(JSON.stringify(res)).not.toContain('private');
  });

  it('an archive with no Saved lists, a corrupt archive and an oversized one are refused', async () => {
    await expect(readTakeoutZip(zip({ 'Takeout/Mail/x.mbox': 'x' }))).rejects.toThrow(TakeoutError);
    await expect(readTakeoutZip(strToU8('PK this is not a zip'))).rejects.toThrow(TakeoutError);
    await expect(readTakeoutZip(new Uint8Array(LIMITS.zipBytes + 1))).rejects.toThrow(/too large/);
  });

  it('a list over the size limit is skipped (never decompressed) and reported', async () => {
    const big = csv(Array.from({ length: 60_000 }, (_, i) => [`Place ${i}`, 'x'.repeat(60), place(`Place ${i}`), '', '']));
    expect(big.length).toBeGreaterThan(LIMITS.csvBytes);
    const res = await readTakeoutZip(zip({ 'Takeout/Saved/Huge.csv': big, 'Takeout/Saved/Small.csv': WANT }));
    expect(res.lists.map((l) => l.name)).toEqual(['Small']);
    expect(res.tooLarge).toBe(1);
  });

  it('paths that try to climb out of the archive are ignored', async () => {
    const res = await readTakeoutZip(zip({ '../evil/Saved.csv': WANT, 'Takeout/Saved/Ok.csv': WANT }));
    expect(res.lists.map((l) => l.name)).toEqual(['Ok']);
  });

  it('more than 5,000 places: the rest is left out and counted', async () => {
    const rows = (n: number, p: string) => csv(Array.from({ length: n }, (_, i) => [`${p} ${i}`, '', place(`${p} ${i}`), '', '']));
    const res = await readTakeoutZip(zip({ 'Takeout/Saved/A.csv': rows(3000, 'A'), 'Takeout/Saved/B.csv': rows(2500, 'B') }));
    expect(res.lists.reduce((n, l) => n + l.places.length, 0)).toBe(LIMITS.places);
    expect(res.overflow).toBe(500);
  });
});

describe('pasted links', () => {
  it('documented Maps URLs name a place; short share links and other text are counted as unreadable', () => {
    const { list, unreadable } = readPastedLinks([
      place('Aba', `&query_place_id=${gid(1)}`),
      'https://maps.app.goo.gl/AbCdEf123',
      'just some words',
      '',
      place('Monteverde, Chicago'),
    ].join('\n'));
    expect(list.places.map((p) => [p.name, p.googlePlaceId])).toEqual([['Aba', gid(1)], ['Monteverde, Chicago', null]]);
    expect(unreadable).toBe(2);
  });
});
