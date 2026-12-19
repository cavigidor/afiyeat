// CP27: reads a Takeout .zip off the main thread, so the iPhone screen stays responsive. The file is read here,
// in the worker, and only the parsed saved lists (or a plain error message) are sent back. Nothing is logged.
import { readTakeoutZip, TakeoutError } from './takeout';

self.onmessage = async (event: MessageEvent<{ file: Blob }>) => {
  try {
    const bytes = new Uint8Array(await event.data.file.arrayBuffer());
    const result = await readTakeoutZip(bytes);
    self.postMessage({ ok: true, result });
  } catch (e) {
    self.postMessage({ ok: false, message: e instanceof TakeoutError ? e.message : null });
  }
};
