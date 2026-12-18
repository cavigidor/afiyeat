// CP27: reading a Google Takeout "Saved" export on the device. Nothing is uploaded, logged or sent anywhere.
//
// Format (Google's Data Portability "Saved" schema, saved.collections): one CSV per collection (list), with
// the columns title, note, item_content_url, tags and comment; an optional collection description is the
// first line, followed by a blank line. Takeout's own files name the list after the file
// ("Saved/Want to go.csv") and write the headers as "Title,Note,URL,Tags,Comment". Both spellings are read.
// Fields vary by service, so every column but the title is optional.
//
// A full Takeout archive (.zip) may hold much more than saved lists. Only .csv entries are ever decompressed,
// within size limits, and only those whose header is the Saved schema are used; nothing else is read or kept.
import { unzipSync, type Unzipped } from 'fflate';
import { googleLinkKind, nameFromMapsUrl, placeIdFromMapsUrl, safeGoogleMapsLink } from './links';

export const LIMITS = {
  /** A .zip chosen on the phone (Takeout of only "Saved" is small; a full archive is refused, not read). */
  zipBytes: 100 * 1024 * 1024,
  /** One list's CSV, compressed or not. */
  csvBytes: 5 * 1024 * 1024,
  lists: 100,
  places: 5_000,
  nameChars: 200,
  noteChars: 2_000,
} as const;

export interface GooglePlace {
  /** Stable within one import: list index and row. */
  key: string;
  listName: string;
  name: string;
  /** The person's own note on the saved place (imported only if they choose). */
  note: string | null;
  /** The saved place's Google Maps link, only if it is a Google Maps link. */
  link: string | null;
  /** A Google Place ID, only when the link is a documented Maps URL that carries one. */
  googlePlaceId: string | null;
}

export interface GoogleList {
  key: string;
  name: string;
  description: string | null;
  places: GooglePlace[];
  /** Saved entries that aren't places on a map (a shopping product, a web page) - never imported, counted. */
  notPlaces: number;
}

export interface TakeoutResult {
  lists: GoogleList[];
  /** CSV files in the archive that weren't Saved lists (not read beyond their header) or were too large. */
  skippedFiles: number;
  /** Of those, the CSV files over the size limit (never decompressed). */
  tooLarge: number;
  /** More places than LIMITS.places: the rest wasn't included (the person is told). */
  overflow: number;
}

export class TakeoutError extends Error {}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new TakeoutError('This file ends in the middle of a quoted field, so it may be damaged.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const HEADERS: Record<string, keyof typeof COL> = {
  title: 'title', note: 'note', url: 'url', item_content_url: 'url', tags: 'tags', comment: 'comment',
};
const COL = { title: -1, note: -1, url: -1, tags: -1, comment: -1 };

const clean = (s: string | undefined, max: number) => (s ?? '').split('\u0000').join('').replace(/\s+/g, ' ').trim().slice(0, max);

/** The header row of a Saved list, or null when these rows aren't one. */
function headerOf(rows: string[][]): { index: number; cols: typeof COL } | null {
  for (let i = 0; i < Math.min(rows.length, 4); i++) {
    const cols = { ...COL };
    rows[i].forEach((h, j) => {
      const k = HEADERS[h.replace(/^\ufeff/, '').trim().toLowerCase()];
      if (k && cols[k] === -1) cols[k] = j;
    });
    if (cols.title !== -1 && (cols.url !== -1 || cols.note !== -1)) return { index: i, cols };
  }
  return null;
}

/** One Saved list from its CSV text, or null when the text isn't a Saved list. */
export function parseSavedCsv(text: string, listName: string, listIndex = 0): GoogleList | null {
  const rows = parseCsv(text.replace(/^\ufeff/, ''));
  const header = headerOf(rows);
  if (!header) return null;
  const description = header.index > 0 ? clean(rows.slice(0, header.index).map((r) => r.join(',')).join(' '), 500) || null : null;
  const { cols } = header;
  const places: GooglePlace[] = [];
  let notPlaces = 0;
  rows.slice(header.index + 1).forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    const rawUrl = cols.url >= 0 ? (r[cols.url] ?? '').trim() : '';
    const kind = rawUrl ? googleLinkKind(rawUrl) : 'invalid';
    // A Saved entry with a link that isn't Google Maps (Shopping, Search, a web page) isn't a place.
    if (rawUrl && kind !== 'maps' && kind !== 'short') { notPlaces++; return; }
    const name = clean(r[cols.title], LIMITS.nameChars) || (nameFromMapsUrl(rawUrl) ?? '');
    if (!name) { notPlaces++; return; }
    const note = [cols.note, cols.comment].filter((c) => c >= 0).map((c) => clean(r[c], LIMITS.noteChars)).filter(Boolean).join(' · ') || null;
    places.push({
      key: `${listIndex}:${i}`,
      listName,
      name,
      note: note ? note.slice(0, LIMITS.noteChars) : null,
      link: safeGoogleMapsLink(rawUrl),
      googlePlaceId: placeIdFromMapsUrl(rawUrl),
    });
  });
  return { key: `list-${listIndex}`, name: listName, description, places, notPlaces };
}

/** "Takeout/Saved/Want to go.csv" -> "Want to go". */
export function listNameFromPath(path: string): string {
  const base = path.split('/').pop() ?? path;
  return clean(base.replace(/\.csv$/i, ''), 100) || 'Saved list';
}

function finish(lists: GoogleList[], skippedFiles: number, tooLarge = 0): TakeoutResult {
  if (lists.length > LIMITS.lists) throw new TakeoutError(`This export has more than ${LIMITS.lists} lists. Export fewer lists at a time.`);
  let room: number = LIMITS.places;
  let overflow = 0;
  const kept = lists.map((l) => {
    const places = l.places.slice(0, Math.max(0, room));
    overflow += l.places.length - places.length;
    room -= places.length;
    return { ...l, places };
  });
  return { lists: kept.sort((a, b) => a.name.localeCompare(b.name)), skippedFiles, tooLarge, overflow };
}

/** A single Saved list exported as .csv. */
export function readSavedCsvFile(text: string, fileName: string): TakeoutResult {
  if (text.length > LIMITS.csvBytes) throw new TakeoutError('That file is too large for one list (over 5 MB).');
  const list = parseSavedCsv(text, listNameFromPath(fileName));
  if (!list) throw new TakeoutError("This isn't a Google Maps saved list. Choose a .csv from the Saved folder of your Takeout export, or the .zip itself.");
  return finish([list], 0);
}

/**
 * A Takeout .zip: only .csv entries are decompressed (each within the size limit), and only Saved lists are
 * used. Everything else in the archive - other Google products' data - is never decompressed or read.
 */
export async function readTakeoutZip(bytes: Uint8Array): Promise<TakeoutResult> {
  if (bytes.byteLength > LIMITS.zipBytes) throw new TakeoutError('That archive is too large. In Google Takeout, choose only "Saved" and export again.');
  let tooLarge = 0;
  let files: Unzipped;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/\.csv$/i.test(f.name) || f.name.split('/').some((p) => p === '..')) return false;
        if (f.originalSize > LIMITS.csvBytes || f.size > LIMITS.csvBytes) { tooLarge++; return false; }
        return true;
      },
    });
  } catch {
    throw new TakeoutError("Couldn't open this .zip. Download the export from Google Takeout again.");
  }
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const lists: GoogleList[] = [];
  let skipped = tooLarge;
  Object.keys(files).sort().forEach((path, i) => {
    const list = parseSavedCsv(decoder.decode(files[path]), listNameFromPath(path), i);
    if (list) lists.push(list); else skipped++;
    delete files[path]; // drop the decompressed bytes at once
  });
  if (!lists.length && tooLarge) throw new TakeoutError('The saved lists in this archive are too large to read here (over 5 MB each).');
  if (!lists.length) throw new TakeoutError('No Google Maps saved lists were found in this archive. In Google Takeout, choose "Saved".');
  return finish(lists, skipped, tooLarge);
}

/**
 * Google Maps links pasted one per line. Only documented Maps URLs name a place (their `query`); a short share
 * link (maps.app.goo.gl) names nothing without asking Google, which Afiyeat doesn't do - it's reported as
 * unreadable, never guessed.
 */
export function readPastedLinks(text: string): { list: GoogleList; unreadable: number } {
  const places: GooglePlace[] = [];
  let unreadable = 0;
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, LIMITS.places).forEach((line, i) => {
    const name = nameFromMapsUrl(line);
    if (!name) { unreadable++; return; }
    places.push({ key: `links:${i}`, listName: 'Pasted links', name, note: null, link: safeGoogleMapsLink(line), googlePlaceId: placeIdFromMapsUrl(line) });
  });
  return { list: { key: 'links', name: 'Pasted links', description: null, places, notPlaces: 0 }, unreadable };
}
