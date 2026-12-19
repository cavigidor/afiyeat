// CP27: reading a Google Takeout "Saved" export on the device. Nothing is uploaded, logged or sent anywhere.
//
// Format (Google's Data Portability "Saved" schema, saved.collections): one CSV per collection (list), with
// the columns title, note, item_content_url, tags and comment; an optional collection description is the
// first line, followed by a blank line. Takeout's own files name the list after the file
// ("Saved/Want to go.csv") and write the headers as "Title,Note,URL,Tags,Comment". Both spellings are read.
// Fields vary by service, so every column but the title is optional.
//
// A full Takeout archive (.zip) may hold much more than saved lists. Only the "Saved" folder's .csv files are
// ever decompressed (see zipReader.ts for how), within per-file and total limits; nothing else in the archive
// is read or kept. Everything left out is reported to the person by kind (never logged).
import { listZipEntries, readZipEntry, ZipError } from './zipReader';
import { googleLinkKind, nameFromMapsUrl, placeIdFromMapsUrl, safeGoogleMapsLink } from './links';

export const LIMITS = {
  /** A .zip chosen on the phone (Takeout of only "Saved" is small; a full archive is refused, not read). */
  zipBytes: 100 * 1024 * 1024,
  /** Entries in the archive's table of contents, checked before any is listed. */
  zipEntries: 5_000,
  /** One list's CSV, after decompression. */
  csvBytes: 5 * 1024 * 1024,
  /** All lists together, after decompression: what's past it is reported, not read. */
  totalBytes: 20 * 1024 * 1024,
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

/** What was left out of an import, by kind. File names are the person's own list names, shown only to them. */
export interface TakeoutReport {
  /** Entries outside the Saved folder: never decompressed or read. */
  otherFiles: number;
  /** Files where a list was expected that aren't Saved lists (header checked, nothing kept). */
  notSaved: string[];
  /** Damaged, protected or in an unsupported format. */
  unreadable: string[];
  /** Over the per-list limit (LIMITS.csvBytes). */
  tooLarge: string[];
  /** Not read because the lists before them used up the total limit (LIMITS.totalBytes). */
  overTotal: string[];
  /** Lists past LIMITS.lists, not read. */
  omittedLists: number;
  /** Places past LIMITS.places, not included. */
  overflow: number;
}

export interface TakeoutResult {
  lists: GoogleList[];
  report: TakeoutReport;
}

const emptyReport = (): TakeoutReport => ({ otherFiles: 0, notSaved: [], unreadable: [], tooLarge: [], overTotal: [], omittedLists: 0, overflow: 0 });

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

function finish(lists: GoogleList[], report: TakeoutReport): TakeoutResult {
  let room: number = LIMITS.places;
  const kept = lists.map((l) => {
    const places = l.places.slice(0, Math.max(0, room));
    report.overflow += l.places.length - places.length;
    room -= places.length;
    return { ...l, places };
  });
  return { lists: kept.sort((a, b) => a.name.localeCompare(b.name)), report };
}

const utf8 = () => new TextDecoder('utf-8', { fatal: false });
/** Lets the screen update between lists when reading on the main thread (no-op in the worker). */
export type Yield = () => Promise<void>;
const noYield: Yield = async () => {};

/**
 * Saved lists chosen as separate .csv files (for example from the Saved folder in Files). Each file is checked
 * on its own, within the same per-list and total limits as an archive.
 */
export async function readSavedCsvFiles(files: { name: string; size: number; text: () => Promise<string> }[], pause: Yield = noYield): Promise<TakeoutResult> {
  const report = emptyReport();
  const lists: GoogleList[] = [];
  let used = 0;
  const chosen = files.filter((f) => /\.csv$/i.test(f.name));
  report.otherFiles = files.length - chosen.length;
  for (const [i, f] of chosen.entries()) {
    const name = listNameFromPath(f.name);
    if (lists.length >= LIMITS.lists) { report.omittedLists++; continue; }
    if (f.size > LIMITS.csvBytes) { report.tooLarge.push(name); continue; }
    if (used + f.size > LIMITS.totalBytes) { report.overTotal.push(name); continue; }
    let list: GoogleList | null;
    try {
      const text = await f.text();
      used += f.size;
      list = parseSavedCsv(text, name, i);
    } catch {
      report.unreadable.push(name);
      continue;
    }
    if (list) lists.push(list); else report.notSaved.push(name);
    await pause();
  }
  if (!lists.length) {
    if (report.tooLarge.length || report.overTotal.length) throw new TakeoutError('These lists are too large to read here (over 5 MB each, or 20 MB together).');
    throw new TakeoutError("This isn't a Google Maps saved list. Choose .csv files from the Saved folder of your Takeout export, or the .zip itself.");
  }
  return finish(lists, report);
}

/** A single Saved list exported as .csv. */
export function readSavedCsvFile(text: string, fileName: string): TakeoutResult {
  if (text.length > LIMITS.csvBytes) throw new TakeoutError('That file is too large for one list (over 5 MB).');
  const list = parseSavedCsv(text, listNameFromPath(fileName));
  if (!list) throw new TakeoutError("This isn't a Google Maps saved list. Choose a .csv from the Saved folder of your Takeout export, or the .zip itself.");
  return finish([list], emptyReport());
}

/**
 * Where Takeout puts saved lists: "Takeout/Saved/<list>.csv" (or "Saved/<list>.csv" when the folder itself was
 * zipped). Nothing outside that folder, in a subfolder of it, or with an unsafe path qualifies.
 */
export function isSavedListEntry(path: string): boolean {
  if (path.includes('\\') || path.startsWith('/') || path.split('/').some((p) => p === '..' || p === '.')) return false;
  return /^(?:Takeout\/)?Saved\/[^/]+\.csv$/i.test(path);
}

const ZIP_MESSAGES: Record<string, string> = {
  'not-zip': "Couldn't open this .zip. Download the export from Google Takeout again.",
  damaged: "Couldn't open this .zip; it looks damaged. Download the export from Google Takeout again.",
  zip64: 'This archive is too large. In Google Takeout, choose only "Saved" and export again.',
  'too-many-entries': 'This archive holds too many files. In Google Takeout, choose only "Saved" and export again.',
};

/**
 * A Takeout .zip. Only Saved-list entries are decompressed, one at a time, each within the per-list limit
 * and all within the total limit; their real size and checksum must match the archive. Other entries -
 * other Google products' data - are never decompressed or read.
 */
export async function readTakeoutZip(bytes: Uint8Array, pause: Yield = noYield): Promise<TakeoutResult> {
  if (bytes.byteLength > LIMITS.zipBytes) throw new TakeoutError('That archive is too large. In Google Takeout, choose only "Saved" and export again.');
  let entries;
  try {
    entries = listZipEntries(bytes, LIMITS.zipEntries);
  } catch (e) {
    throw new TakeoutError(ZIP_MESSAGES[e instanceof ZipError ? e.problem : 'damaged']);
  }
  const report = emptyReport();
  const files = entries.filter((e) => !e.isDirectory);
  const saved = files.filter((e) => isSavedListEntry(e.name)).sort((a, b) => a.name.localeCompare(b.name));
  report.otherFiles = files.length - saved.length;
  if (!saved.length) throw new TakeoutError('No "Saved" folder was found in this archive. In Google Takeout, choose "Saved" and export again.');

  const decoder = utf8();
  const lists: GoogleList[] = [];
  let used = 0;
  for (const [i, entry] of saved.entries()) {
    const name = listNameFromPath(entry.name);
    if (lists.length >= LIMITS.lists) { report.omittedLists++; continue; }
    if (entry.declaredSize > LIMITS.csvBytes) { report.tooLarge.push(name); continue; }
    const room = LIMITS.totalBytes - used;
    if (entry.declaredSize > room) { report.overTotal.push(name); continue; }
    // Decompress with the tighter of the two limits, whatever the archive declares.
    const data = readZipEntry(bytes, entry, Math.min(LIMITS.csvBytes, room));
    if (data === 'too-large') { (room < LIMITS.csvBytes ? report.overTotal : report.tooLarge).push(name); continue; }
    if (typeof data === 'string') { report.unreadable.push(name); continue; }
    used += data.length;
    let list: GoogleList | null;
    try {
      list = parseSavedCsv(decoder.decode(data), name, i);
    } catch {
      report.unreadable.push(name);
      continue;
    }
    if (list) lists.push(list); else report.notSaved.push(name);
    await pause();
  }
  if (!lists.length) {
    if (report.tooLarge.length || report.overTotal.length) throw new TakeoutError('The saved lists in this archive are too large to read here (over 5 MB each, or 20 MB together).');
    if (report.unreadable.length) throw new TakeoutError("Couldn't read the saved lists in this archive; it may be damaged. Download the export from Google Takeout again.");
    throw new TakeoutError('No Google Maps saved lists were found in this archive. In Google Takeout, choose "Saved".');
  }
  return finish(lists, report);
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
