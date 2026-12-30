// CP27: a bounded reader for the Google Takeout .zip, written for untrusted input.
//
// - The archive's table of contents (central directory) is read first. Its entry count is checked before
//   any entry is listed, and every offset and length is checked against the archive's real size.
// - Nothing is decompressed until the caller picks the entries it wants. Every other entry is never
//   touched.
// - Decompression is streamed in small pieces and stops as soon as the output passes the caller's limit,
//   whatever size the archive declares. The result must then match the declared size and CRC-32, so lying
//   or damaged metadata is caught rather than trusted.
// - ZIP64 archives, encrypted entries and methods other than stored and deflate are refused (Takeout's
//   "Saved" exports use none of them).
import { Inflate } from 'fflate';

export interface ZipEntry {
  name: string;
  /** 0 stored, 8 deflate. */
  method: number;
  flags: number;
  compressedSize: number;
  /** As declared by the archive: used only to refuse early, never trusted for allocation. */
  declaredSize: number;
  crc: number;
  localOffset: number;
  isDirectory: boolean;
}

export type ZipProblem = 'not-zip' | 'zip64' | 'too-many-entries' | 'damaged';
export class ZipError extends Error {
  constructor(readonly problem: ZipProblem) { super(problem); }
}

/** Why one entry couldn't be read (the rest of the archive is still read). */
export type EntryProblem = 'too-large' | 'damaged' | 'unsupported';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;

/** The archive's table of contents. Throws ZipError when the archive can't be read safely. */
export function listZipEntries(bytes: Uint8Array, maxEntries: number): ZipEntry[] {
  if (bytes.length < 22) throw new ZipError('not-zip');
  // End of central directory: the last 22 bytes, plus a comment of up to 65,535 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22, stop = Math.max(0, bytes.length - 22 - 0xffff); i >= stop; i--) {
    if (u32(bytes, i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('not-zip');
  const total = u16(bytes, eocd + 10);
  const cdSize = u32(bytes, eocd + 12);
  const cdOffset = u32(bytes, eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError('zip64');
  if (u16(bytes, eocd + 4) !== 0 || u16(bytes, eocd + 8) !== total) throw new ZipError('damaged'); // multi-disk
  if (total > maxEntries) throw new ZipError('too-many-entries');
  if (cdOffset + cdSize > eocd) throw new ZipError('damaged');

  const names = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipEntry[] = [];
  const end = cdOffset + cdSize;
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (p + 46 > end || u32(bytes, p) !== CENTRAL) throw new ZipError('damaged');
    const nameLength = u16(bytes, p + 28);
    const next = p + 46 + nameLength + u16(bytes, p + 30) + u16(bytes, p + 32);
    if (next > end) throw new ZipError('damaged');
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    entries.push({
      name,
      flags: u16(bytes, p + 8),
      method: u16(bytes, p + 10),
      crc: u32(bytes, p + 16),
      compressedSize: u32(bytes, p + 20),
      declaredSize: u32(bytes, p + 24),
      localOffset: u32(bytes, p + 42),
      isDirectory: name.endsWith('/'),
    });
    p = next;
  }
  return entries;
}

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array, crc = 0): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = ~crc;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** Compressed input fed per step: at most ~1 MB of output per step even for a maximally compressed stream. */
const STEP = 1024;
const TOO_LARGE = new Error('too-large');

/**
 * One entry's bytes, decompressed with a hard output limit. Returns a problem instead of throwing, so one
 * bad entry never stops the others.
 */
export function readZipEntry(bytes: Uint8Array, entry: ZipEntry, maxBytes: number): Uint8Array | EntryProblem {
  if (entry.flags & 0x1) return 'unsupported'; // encrypted
  if (entry.method !== 0 && entry.method !== 8) return 'unsupported';
  if (entry.declaredSize > maxBytes) return 'too-large';
  const local = entry.localOffset;
  if (local + 30 > bytes.length || u32(bytes, local) !== LOCAL) return 'damaged';
  const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
  const end = start + entry.compressedSize;
  if (end > bytes.length) return 'damaged';
  const input = bytes.subarray(start, end);

  let out: Uint8Array;
  if (entry.method === 0) {
    if (input.length > maxBytes) return 'too-large';
    out = input.slice();
  } else {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let finished = false;
    const inflate = new Inflate((chunk, final) => {
      total += chunk.length;
      if (total > maxBytes) throw TOO_LARGE;
      chunks.push(chunk);
      if (final) finished = true;
    });
    try {
      for (let i = 0; i < input.length; i += STEP) inflate.push(input.subarray(i, Math.min(i + STEP, input.length)), i + STEP >= input.length);
      if (!input.length) inflate.push(new Uint8Array(0), true);
    } catch (e) {
      return e === TOO_LARGE ? 'too-large' : 'damaged';
    }
    if (!finished) return 'damaged';
    out = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
  }
  // The real contents must match what the archive declares.
  if (out.length !== entry.declaredSize || crc32(out) !== entry.crc) return 'damaged';
  return out;
}
