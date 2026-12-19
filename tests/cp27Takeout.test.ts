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
    // Outside the Saved folder: mail, contacts, the browser page - never opened, just counted.
    expect(res.report.otherFiles).toBe(3);
    expect(res.report.notSaved).toEqual([]);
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
    expect(res.report.tooLarge).toEqual(['Huge']);
  });

  it('paths that try to climb out of the archive are ignored', async () => {
    const res = await readTakeoutZip(zip({ '../evil/Saved.csv': WANT, 'Takeout/Saved/../Saved/X.csv': WANT, '/Saved/Abs.csv': WANT, 'Takeout/Saved/Ok.csv': WANT }));
    expect(res.lists.map((l) => l.name)).toEqual(['Ok']);
    expect(res.report.otherFiles).toBe(3);
  });

  it('more than 5,000 places: the rest is left out and counted', async () => {
    const rows = (n: number, p: string) => csv(Array.from({ length: n }, (_, i) => [`${p} ${i}`, '', place(`${p} ${i}`), '', '']));
    const res = await readTakeoutZip(zip({ 'Takeout/Saved/A.csv': rows(3000, 'A'), 'Takeout/Saved/B.csv': rows(2500, 'B') }));
    expect(res.lists.reduce((n, l) => n + l.places.length, 0)).toBe(LIMITS.places);
    expect(res.report.overflow).toBe(500);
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

// ---------------------------------------------------------------------------------------------------------
// CP27 corrections: the bounded archive reader.
import { listZipEntries, readZipEntry } from '@/lib/googleMaps/zipReader';
import { isSavedListEntry, readSavedCsvFiles } from '@/lib/googleMaps/takeout';

const enc = (files: Record<string, string | Uint8Array>, level: 0 | 1 | 6 = 6) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])), { level });
/** Overwrites a 32-bit field of one central-directory entry (to forge archive metadata). */
function patchCentral(bytes: Uint8Array, name: string, offset: number, value: number) {
  const target = strToU8(name);
  for (let p = 0; p < bytes.length - 46; p++) {
    if (bytes[p] === 0x50 && bytes[p + 1] === 0x4b && bytes[p + 2] === 1 && bytes[p + 3] === 2) {
      const n = bytes[p + 28] | (bytes[p + 29] << 8);
      if (n === target.length && target.every((b, i) => bytes[p + 46 + i] === b)) {
        new DataView(bytes.buffer, bytes.byteOffset).setUint32(p + offset, value, true);
        return;
      }
    }
  }
  throw new Error('entry not found');
}
const bigList = (prefix: string, bytes: number) => {
  const rows: string[] = ['Saved places', '', 'Title,Note,URL,Tags,Comment'];
  let size = 60;
  for (let i = 0; size < bytes; i++) {
    const line = `${prefix} ${i},${'n'.repeat(40)},${place(`${prefix} ${i}`)},,`;
    rows.push(line);
    size += line.length + 1;
  }
  return rows.join('\n');
};

describe('CP27 correction: archive limits and integrity', () => {
  it('only Takeout/Saved/<list>.csv (or Saved/<list>.csv) qualifies', () => {
    expect(isSavedListEntry('Takeout/Saved/Want to go.csv')).toBe(true);
    expect(isSavedListEntry('Saved/Favorites.csv')).toBe(true);
    for (const p of ['Takeout/Contacts/All Contacts.csv', 'Takeout/Saved/sub/X.csv', 'Takeout/Saved/X.json', 'Other/Saved/X.csv',
      'Takeout/Saved/../Mail/X.csv', '/Saved/X.csv', 'Takeout\\Saved\\X.csv', 'Takeout/My Activity/Maps/MyActivity.csv']) {
      expect(isSavedListEntry(p), p).toBe(false);
    }
  });

  it('many individually valid lists over the 20 MB total: lists past the total are reported, not read', async () => {
    const four = bigList('P', 4 * 1024 * 1024);
    expect(four.length).toBeLessThan(LIMITS.csvBytes);
    const res = await readTakeoutZip(enc({
      'Takeout/Saved/A.csv': four, 'Takeout/Saved/B.csv': four, 'Takeout/Saved/C.csv': four,
      'Takeout/Saved/D.csv': four, 'Takeout/Saved/E.csv': four, 'Takeout/Saved/F.csv': four,
    }, 1));
    expect(res.lists.map((l) => l.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(res.report.overTotal).toEqual(['E', 'F']);
    expect(res.report.overflow).toBeGreaterThan(0);
  }, 30_000);

  it('a zip bomb that lies about its size stops at the limit, not after decompressing it all', async () => {
    const bomb = enc({ 'Takeout/Saved/Bomb.csv': `Title,Note,URL\n${'a'.repeat(12 * 1024 * 1024)}`, 'Takeout/Saved/Ok.csv': WANT });
    patchCentral(bomb, 'Takeout/Saved/Bomb.csv', 24, 1000); // declared size: 1,000 bytes
    const res = await readTakeoutZip(bomb);
    expect(res.lists.map((l) => l.name)).toEqual(['Ok']);
    expect(res.report.tooLarge).toEqual(['Bomb']);
  });

  it('contents that don\'t match the declared size or checksum are reported as damaged', async () => {
    const z = enc({ 'Takeout/Saved/A.csv': WANT, 'Takeout/Saved/B.csv': WANT });
    patchCentral(z, 'Takeout/Saved/A.csv', 16, 0x12345678); // CRC-32
    patchCentral(z, 'Takeout/Saved/B.csv', 24, WANT.length - 3); // declared size
    await expect(readTakeoutZip(z)).rejects.toThrow(/damaged/);
    const z2 = enc({ 'Takeout/Saved/A.csv': WANT, 'Takeout/Saved/Ok.csv': WANT });
    patchCentral(z2, 'Takeout/Saved/A.csv', 16, 0x12345678);
    const res = await readTakeoutZip(z2);
    expect(res.lists.map((l) => l.name)).toEqual(['Ok']);
    expect(res.report.unreadable).toEqual(['A']);
  });

  it('a truncated archive and an archive with too many entries are refused before anything is decompressed', async () => {
    const z = enc({ 'Takeout/Saved/A.csv': WANT });
    await expect(readTakeoutZip(z.subarray(0, z.length - 30))).rejects.toThrow(TakeoutError);
    const many: Record<string, string> = {};
    for (let i = 0; i <= LIMITS.zipEntries; i++) many[`Takeout/Photos/${i}.txt`] = '';
    await expect(readTakeoutZip(enc(many, 0))).rejects.toThrow(/too many files/);
  });

  it('entries outside Saved are never decompressed - even a corrupt one goes unnoticed', async () => {
    const z = enc({ 'Takeout/Mail/All mail.csv': 'x'.repeat(5000), 'Takeout/Saved/Ok.csv': WANT });
    patchCentral(z, 'Takeout/Mail/All mail.csv', 16, 0xdeadbeef); // would be "damaged" if it were read
    const res = await readTakeoutZip(z);
    expect(res.report).toMatchObject({ otherFiles: 1, unreadable: [], notSaved: [] });
  });

  it('encrypted and unsupported entries are reported, not read', () => {
    const z = enc({ 'Takeout/Saved/A.csv': WANT });
    const [entry] = listZipEntries(z, 10);
    expect(readZipEntry(z, { ...entry, flags: 1 }, LIMITS.csvBytes)).toBe('unsupported');
    expect(readZipEntry(z, { ...entry, method: 12 }, LIMITS.csvBytes)).toBe('unsupported');
    expect(readZipEntry(z, { ...entry, localOffset: z.length - 10 }, LIMITS.csvBytes)).toBe('damaged');
    expect(readZipEntry(z, { ...entry, compressedSize: z.length * 2 }, LIMITS.csvBytes)).toBe('damaged');
  });

  it('a Saved CSV that isn\'t a saved list is named in the report', async () => {
    const res = await readTakeoutZip(enc({ 'Takeout/Saved/Notes.csv': 'Date,Amount\n1,2\n', 'Takeout/Saved/Ok.csv': WANT }));
    expect(res.report.notSaved).toEqual(['Notes']);
  });

  it('more than 100 lists: the first 100 are read, the rest counted', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < LIMITS.lists + 5; i++) files[`Takeout/Saved/L${String(i).padStart(3, '0')}.csv`] = csv([['P', '', place(`P${i}`), '', '']]);
    const res = await readTakeoutZip(enc(files));
    expect(res.lists).toHaveLength(LIMITS.lists);
    expect(res.report.omittedLists).toBe(5);
  });
});

describe('CP27 correction: separately chosen .csv lists', () => {
  const file = (name: string, text: string) => ({ name, size: text.length, text: async () => text });
  it('several lists at once; non-lists, oversized and over-total files reported', async () => {
    const four = bigList('Q', 4 * 1024 * 1024);
    const res = await readSavedCsvFiles([
      file('Want to go.csv', WANT), file('Favorites.csv', csv([['Kasama', '', place('Kasama'), '', '']])),
      file('contacts.csv', 'name,email\nA,a@example.com\n'),
      file('Huge.csv', 'x'.repeat(LIMITS.csvBytes + 1)),
      file('Q1.csv', four), file('Q2.csv', four), file('Q3.csv', four), file('Q4.csv', four), file('Q5.csv', four),
    ]);
    expect(res.lists.map((l) => l.name)).toEqual(['Favorites', 'Q1', 'Q2', 'Q3', 'Q4', 'Want to go']);
    expect(res.report.notSaved).toEqual(['contacts']);
    expect(res.report.tooLarge).toEqual(['Huge']);
    expect(res.report.overTotal).toEqual(['Q5']);
    expect(JSON.stringify(res)).not.toContain('a@example.com');
  }, 30_000);

  it('nothing usable: a plain error', async () => {
    await expect(readSavedCsvFiles([file('contacts.csv', 'name,email\n')])).rejects.toThrow(TakeoutError);
  });
});
