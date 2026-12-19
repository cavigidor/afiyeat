/**
 * CP27 correction: the chosen file is read off the main thread when a worker can start, on the main thread
 * (pausing between lists) when it can't, and reading can be stopped. Synthetic data only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readGoogleFiles, ReadCancelled, setTakeoutWorkerFactory } from '@/lib/googleMaps/readGoogleFiles';
import { readTakeoutZip, TakeoutError } from '@/lib/googleMaps/takeout';

const LIST = 'Title,Note,URL\nAba,,https://www.google.com/maps/search/?api=1&query=Aba\n';
const zipFile = (files: Record<string, string>, name = 'takeout.zip') =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))], name, { type: 'application/zip' });

/** A stand-in Worker running the same reader, as the real worker does. */
class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor(private mode: 'ok' | 'fail-to-start' | 'hang') {}
  postMessage({ file }: { file: Blob }) {
    if (this.mode === 'fail-to-start') { setTimeout(() => this.onerror?.({ preventDefault() {} } as ErrorEvent)); return; }
    if (this.mode === 'hang') return;
    const bytes = new Promise<ArrayBuffer>((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result as ArrayBuffer); r.readAsArrayBuffer(file); });
    void bytes.then((b) => readTakeoutZip(new Uint8Array(b))).then(
      (result) => this.onmessage?.({ data: { ok: true, result } } as MessageEvent),
      (e) => this.onmessage?.({ data: { ok: false, message: e instanceof TakeoutError ? e.message : null } } as MessageEvent),
    );
  }
  terminate() { this.terminated = true; }
}

afterEach(() => setTakeoutWorkerFactory(() => null));

describe('reading the chosen file', () => {
  it('a .zip is read in the worker', async () => {
    let made: FakeWorker | null = null;
    setTakeoutWorkerFactory(() => (made = new FakeWorker('ok')) as unknown as Worker);
    const res = await readGoogleFiles([zipFile({ 'Takeout/Saved/A.csv': LIST })]);
    expect(res.lists.map((l) => l.name)).toEqual(['A']);
    expect(made!.terminated).toBe(true);
  });

  it('the worker\'s plain error message reaches the person', async () => {
    setTakeoutWorkerFactory(() => new FakeWorker('ok') as unknown as Worker);
    await expect(readGoogleFiles([zipFile({ 'Takeout/Mail/x.csv': 'x' })])).rejects.toThrow(/No "Saved" folder/);
  });

  it('a worker that can\'t start: read on the main thread instead', async () => {
    setTakeoutWorkerFactory(() => new FakeWorker('fail-to-start') as unknown as Worker);
    const res = await readGoogleFiles([zipFile({ 'Takeout/Saved/A.csv': LIST })]);
    expect(res.lists).toHaveLength(1);
  });

  it('no workers at all (tests, old WebViews): main thread', async () => {
    const res = await readGoogleFiles([zipFile({ 'Takeout/Saved/A.csv': LIST, 'Takeout/Saved/B.csv': LIST })]);
    expect(res.lists.map((l) => l.name)).toEqual(['A', 'B']);
  });

  it('Stop ends the worker at once', async () => {
    let made: FakeWorker | null = null;
    setTakeoutWorkerFactory(() => (made = new FakeWorker('hang')) as unknown as Worker);
    const controller = new AbortController();
    const reading = readGoogleFiles([zipFile({ 'Takeout/Saved/A.csv': LIST })], controller.signal);
    controller.abort();
    await expect(reading).rejects.toBeInstanceOf(ReadCancelled);
    expect(made!.terminated).toBe(true);
  });

  it('Stop on the main thread ends at the next pause', async () => {
    const controller = new AbortController();
    const files: Record<string, string> = {};
    for (let i = 0; i < 20; i++) files[`Takeout/Saved/L${i}.csv`] = LIST;
    const reading = readGoogleFiles([zipFile(files)], controller.signal);
    controller.abort();
    await expect(reading).rejects.toBeInstanceOf(ReadCancelled);
  });

  it('several .csv lists; mixed or unsupported choices are refused plainly', async () => {
    const csv = (n: string) => new File([LIST], n, { type: 'text/csv' });
    expect((await readGoogleFiles([csv('A.csv'), csv('B.csv')])).lists).toHaveLength(2);
    await expect(readGoogleFiles([csv('A.csv'), zipFile({})])).rejects.toThrow(/not both/);
    await expect(readGoogleFiles([zipFile({}), zipFile({}, 'b.zip')])).rejects.toThrow(/one Takeout .zip/);
    await expect(readGoogleFiles([new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })])).rejects.toThrow(/Choose the .zip/);
  });
});
