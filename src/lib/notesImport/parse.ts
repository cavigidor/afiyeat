// CP12: turn a list copied from Apple Notes (or any notes app, or a .md/.txt file) into rows to review.
//
// Local and deterministic: no network, no AI. Nothing is ever dropped silently - every non-blank line
// becomes a row. Rows we're sure about are "item" rows (selected); anything we aren't sure about is shown
// for review ("heading" for a sub-heading inside the list, "detail" for an indented line under an item,
// "long" for a line that reads like a sentence) and starts deselected, so the person decides.

export const MAX_INPUT_CHARS = 100_000;
export const MAX_ROWS = 500;
export const MAX_NAME_LENGTH = 200;

export type RowKind = 'item' | 'heading' | 'detail' | 'long';

export interface ParsedRow {
  /** Stable within one parse: line number based. */
  key: string;
  /** 1-based line in the original text. */
  line: number;
  kind: RowKind;
  name: string;
  /** An address the line states explicitly ("Monteverde - 1020 W Madison St"), else null. */
  address: string | null;
  /** Checklist state: true = ticked, false = unticked box, null = no box at all. */
  checked: boolean | null;
  /** Why a row is shown for review rather than as a plain item. */
  note?: string;
}

export interface ParseResult {
  /** A clear heading, suggested as the list name. */
  title: string | null;
  /**
   * CP15: the title's own line as an importable row. If the first line was really an item (detection
   * guessed wrong), the person can put it back in the list with one tap - nothing is lost.
   */
  titleRow: ParsedRow | null;
  rows: ParsedRow[];
  /** Rows beyond MAX_ROWS that weren't included (the person is told). */
  overflow: number;
  /** The input was longer than MAX_INPUT_CHARS and was cut (the person is told). */
  truncated: boolean;
}

// "- ", "* ", "+ ", "• ", "◦ ", "▪ ", "– ", "— ", "· " bullets.
const BULLET = /^[-*+•◦▪‣–—·●○■]\s+/u;
// "1. ", "1) ", "(1) ", "1 - "
const NUMBERED = /^(?:\(\d{1,4}\)|\d{1,4}[.)])\s+/u;
// Markdown checklist: "[ ]", "[x]", "[X]" (after a bullet, or alone).
const MD_BOX = /^\[([ xX✓✔])\]\s*/u;
// Unicode boxes Apple Notes and others paste: unticked / ticked.
const UNI_UNCHECKED = /^(?:☐|◻️|⬜️?|□)\s*/u;
const UNI_CHECKED = /^(?:☑️?|☒|✅|✔️?|✓)\s*/u;
const MD_HEADING = /^#{1,6}\s+/u;
// An explicit street address after a separator: a house number, words, and a street-type word.
const ADDRESS = /^(\d{1,6}[A-Za-z]?\s+(?:[NSEW]\.?\s+)?[\p{L}\p{N}'’.\s-]{2,60}?\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pl|Place|Ct|Court|Pkwy|Parkway|Hwy|Highway|Sq|Square|Ter|Terrace)\b\.?(?:[\s,].{0,60})?)$/iu;
const ADDRESS_SEPARATOR = /\s+(?:[-–—|@]|at)\s+|,\s+/u;

const clean = (s: string) => s.replace(/\u00a0/g, ' ').replace(/[\u200b\u200c\ufeff]/g, '').trim();
// Markdown emphasis around a whole name ("**Aba**", "_Dune_") is formatting, not part of the name.
const stripEmphasis = (s: string) => s.replace(/^(\*\*|__|\*|_|~~)(.+)\1$/u, '$2').trim();
const indentOf = (raw: string) => {
  const m = raw.match(/^[\t ]*/u)![0];
  return m.replace(/\t/g, '    ').length;
};

/** Split "Name - 123 Main St" into a name and an explicit address. Anything less certain stays the name. */
export function splitAddress(text: string): { name: string; address: string | null } {
  const parts = text.split(ADDRESS_SEPARATOR);
  if (parts.length < 2) return { name: text, address: null };
  // Try each separator position from the left: the first tail that is clearly an address wins.
  let offset = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    offset = text.indexOf(parts[i], offset) + parts[i].length;
    const head = text.slice(0, offset).trim();
    const tail = text.slice(offset).replace(/^(?:\s+(?:[-–—|@]|at)\s+|,\s+)/u, '').trim();
    if (head && ADDRESS.test(tail)) return { name: head, address: tail };
  }
  return { name: text, address: null };
}

function stripMarker(line: string): { text: string; checked: boolean | null; marked: boolean } {
  let text = line;
  let marked = false;
  if (BULLET.test(text)) { text = text.replace(BULLET, ''); marked = true; }
  else if (NUMBERED.test(text)) { text = text.replace(NUMBERED, ''); marked = true; }
  let checked: boolean | null = null;
  const box = text.match(MD_BOX);
  if (box) {
    checked = box[1] !== ' ';
    text = text.replace(MD_BOX, '');
    marked = true;
  } else if (UNI_CHECKED.test(text)) {
    checked = true; text = text.replace(UNI_CHECKED, ''); marked = true;
  } else if (UNI_UNCHECKED.test(text)) {
    checked = false; text = text.replace(UNI_UNCHECKED, ''); marked = true;
  }
  return { text: stripEmphasis(clean(text)), checked, marked };
}

const looksLikeSentence = (s: string) => {
  const words = s.split(/\s+/).length;
  return (words > 14 && /[.!?]$/.test(s)) || words > 24;
};
// A line that is only a list marker ("-", "*", "1.") carries nothing.
const BARE_MARKER = /^(?:[-*+•◦▪‣–—·●○■]+|\d{1,4}[.)])$/u;

export function parseNotes(input: string): ParseResult {
  const truncated = input.length > MAX_INPUT_CHARS;
  const text = (truncated ? input.slice(0, MAX_INPUT_CHARS) : input).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');

  let title: string | null = null;
  const rows: ParsedRow[] = [];
  let overflow = 0;
  let seenItem = false;
  let lastItemIndent = -1;

  // The title: a Markdown heading, or the first non-blank line when it has no list marker and is
  // followed by a blank line or by marked list lines (the way Apple Notes puts a note's title first).
  const firstIdx = lines.findIndex((l) => clean(l) !== '' && !BARE_MARKER.test(clean(l)));
  if (firstIdx !== -1) {
    const first = clean(lines[firstIdx]);
    const next = lines.slice(firstIdx + 1).find((l) => clean(l) !== '' && !BARE_MARKER.test(clean(l)));
    const nextMarked = next != null && stripMarker(clean(next)).marked;
    const blankAfter = firstIdx + 1 < lines.length && clean(lines[firstIdx + 1]) === '';
    if (MD_HEADING.test(first)) title = stripEmphasis(first.replace(MD_HEADING, '').replace(/:$/, '').trim());
    else if (!stripMarker(first).marked && first.length <= 80 && (blankAfter || nextMarked) && next != null) title = stripEmphasis(first.replace(/:$/, '').trim());
  }

  lines.forEach((raw, i) => {
    const line = clean(raw);
    if (!line || BARE_MARKER.test(line)) return;
    if (i === firstIdx && title) return; // used as the list name (and offered back as titleRow)
    if (rows.length >= MAX_ROWS) { overflow++; return; }
    const indent = indentOf(raw.replace(/\u00a0/g, ' '));
    const key = `L${i + 1}`;

    if (MD_HEADING.test(line)) {
      rows.push({ key, line: i + 1, kind: 'heading', name: stripEmphasis(line.replace(MD_HEADING, '')), address: null, checked: null, note: 'Looks like a heading' });
      return;
    }
    const { text: body, checked, marked } = stripMarker(line);
    if (!body) return; // a bare bullet or empty box: nothing to keep
    // A short unmarked line ending in ":" among marked items is a sub-heading ("Italian:").
    if (!marked && /:$/.test(body) && body.length <= 60) {
      rows.push({ key, line: i + 1, kind: 'heading', name: body.replace(/:$/, ''), address: null, checked: null, note: 'Looks like a heading' });
      return;
    }
    const { name, address } = splitAddress(body);
    // CP15: nothing is shortened silently. A line over the limit is kept for review (not selected), and
    // says that only its first 200 characters would be imported.
    const over = name.length > MAX_NAME_LENGTH;
    const clipped = over ? name.slice(0, MAX_NAME_LENGTH) : name;
    const overNote = over ? `Over ${MAX_NAME_LENGTH} characters: only the first ${MAX_NAME_LENGTH} would be imported` : '';
    const withOver = (note: string) => [note, overNote].filter(Boolean).join(' · ');
    if (seenItem && indent > lastItemIndent && indent >= 2 && lastItemIndent >= 0) {
      rows.push({ key, line: i + 1, kind: 'detail', name: clipped, address, checked, note: withOver('Indented under the item above') });
      return;
    }
    if (looksLikeSentence(name) || over) {
      rows.push({ key, line: i + 1, kind: 'long', name: clipped, address, checked, note: withOver(looksLikeSentence(name) ? 'Reads like a sentence' : '') });
      return;
    }
    rows.push({ key, line: i + 1, kind: 'item', name: clipped, address, checked });
    seenItem = true;
    lastItemIndent = indent;
  });

  let titleRow: ParsedRow | null = null;
  if (title && firstIdx !== -1) {
    const { text: body, checked } = stripMarker(clean(lines[firstIdx]).replace(MD_HEADING, ''));
    const { name, address } = splitAddress(stripEmphasis(body.replace(/:$/, '').trim()));
    if (name) titleRow = { key: `L${firstIdx + 1}`, line: firstIdx + 1, kind: 'item', name: name.slice(0, MAX_NAME_LENGTH), address, checked, note: 'Was used as the list name' };
  }
  return { title: title || null, titleRow, rows, overflow, truncated };
}

// ---------------------------------------------------------------------------
// Preset suggestion from the heading (a suggestion only; the person chooses)
// ---------------------------------------------------------------------------
const PRESET_WORDS: [string, RegExp][] = [
  ['coffee_shops', /\b(caf[eé]s?|coffee ?shops?|coffee places?)\b/iu],
  ['coffee_beans', /\b(coffee beans?|beans|roasters? to buy)\b/iu],
  ['restaurants', /\b(restaurants?|places to eat|food spots?|eats|brunch|dinner spots?)\b/iu],
  ['bars_nightlife', /\b(bars?|cocktails?|nightlife|pubs?|clubs?|rooftops?)\b/iu],
  ['things_to_do', /\b(things to do|activities|museums?|to do in|experiences?)\b/iu],
  ['travel', /\b(travel|trips?|destinations?|countries|cities to visit|places to visit)\b/iu],
  ['movies', /\b(movies?|films?|cinema|watchlist)\b/iu],
  ['shows', /\b(shows|series|tv|tv shows?)\b/iu],
  ['books', /\b(books?|reading list|to read|novels?)\b/iu],
  ['wines', /\b(wines?|vino|bottles)\b/iu],
  ['beers', /\b(beers?|brews?|ipas?)\b/iu],
  ['drinks', /\b(drinks|spirits|whisk(?:e)?y|sake|tea)\b/iu],
  ['concerts', /\b(concerts?|gigs?|live music|bands to see)\b/iu],
  ['stores', /\b(stores?|shops|shopping|boutiques?)\b/iu],
];

/** The one preset a heading clearly names, or null when it names none or more than one. */
export function suggestPreset(title: string | null): string | null {
  if (!title) return null;
  const hits = PRESET_WORDS.filter(([, re]) => re.test(title)).map(([k]) => k);
  // "Coffee shops" also says "shops": the more specific coffee preset wins.
  const unique = hits.includes('coffee_shops') ? hits.filter((k) => k !== 'stores' && k !== 'coffee_beans') : hits;
  return unique.length === 1 ? unique[0] : null;
}

/** Name comparison used for duplicates in the preview (the save-time check is case-insensitive too). */
export const normalizeName = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
