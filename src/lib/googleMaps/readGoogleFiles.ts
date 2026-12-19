// CP27: what the "Choose the Takeout file" button reads. A .zip is read in a Web Worker when one can start
// (falling back to the main thread, pausing between lists, when it can't); .csv files are read one by one.
// Everything stays on the phone. Stopping (AbortSignal) ends the worker or the next pause.
import { LIMITS, readSavedCsvFiles, readTakeoutZip, TakeoutError, type TakeoutResult, type Yield } from './takeout';

export class ReadCancelled extends Error {}

const isZip = (f: File) => /\.zip$/i.test(f.name) || /zip/.test(f.type);
const isCsv = (f: File) => /\.csv$/i.test(f.name) || f.type === 'text/csv';

function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
function textOf(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return bytesOf(file).then((b) => new TextDecoder('utf-8', { fatal: false }).decode(b));
}

const pauser = (signal?: AbortSignal): Yield => async () => {
  await new Promise((r) => setTimeout(r, 0));
  if (signal?.aborted) throw new ReadCancelled();
};

/** Starts the worker, or returns null when workers aren't available here. */
type WorkerFactory = () => Worker | null;
let makeWorker: WorkerFactory = () => {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./takeout.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
};
/** Tests only. */
export function setTakeoutWorkerFactory(factory: WorkerFactory) { makeWorker = factory; }

function inWorker(file: File, signal?: AbortSignal): Promise<TakeoutResult | 'unavailable'> {
  const worker = makeWorker();
  if (!worker) return Promise.resolve('unavailable');
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => { if (settled) return; settled = true; worker.terminate(); signal?.removeEventListener('abort', onAbort); fn(); };
    const onAbort = () => done(() => reject(new ReadCancelled()));
    signal?.addEventListener('abort', onAbort);
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: TakeoutResult; message?: string | null }>) => done(() => {
      if (e.data?.ok && e.data.result) resolve(e.data.result);
      else reject(new TakeoutError(e.data?.message ?? "Couldn't read that file. Make sure it's the file Google Takeout made, and try again."));
    });
    // The worker couldn't start or crashed (for example an older WebView): read here instead.
    worker.onerror = (e) => { e.preventDefault?.(); done(() => resolve('unavailable')); };
    worker.postMessage({ file });
  });
}

/** The chosen Takeout file(s): one .zip, or one or more Saved-list .csv files. */
export async function readGoogleFiles(files: File[], signal?: AbortSignal): Promise<TakeoutResult> {
  if (!files.length) throw new TakeoutError('Choose the .zip file from Google Takeout.');
  const zips = files.filter(isZip);
  const csvs = files.filter(isCsv);
  if (zips.length + csvs.length !== files.length) throw new TakeoutError('Choose the .zip file from Google Takeout (or .csv lists from its Saved folder).');
  if (zips.length && csvs.length) throw new TakeoutError('Choose either the Takeout .zip or .csv lists, not both.');
  if (zips.length > 1) throw new TakeoutError('Choose one Takeout .zip at a time.');
  if (zips.length) {
    const zip = zips[0];
    if (zip.size > LIMITS.zipBytes) throw new TakeoutError('That archive is too large (over 100 MB). In Google Takeout, choose only "Saved" and export again.');
    const viaWorker = await inWorker(zip, signal);
    if (viaWorker !== 'unavailable') return viaWorker;
    if (signal?.aborted) throw new ReadCancelled();
    return readTakeoutZip(await bytesOf(zip), pauser(signal));
  }
  return readSavedCsvFiles(csvs.map((f) => ({ name: f.name, size: f.size, text: () => textOf(f) })), pauser(signal));
}
