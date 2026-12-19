import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileArchive, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { readPastedLinks, TakeoutError, type GoogleList } from '@/lib/googleMaps/takeout';
import { reportNotices } from '@/lib/googleMaps/reportNotices';
import { readGoogleFiles, ReadCancelled } from '@/lib/googleMaps/readGoogleFiles';

export const TAKEOUT_URL = 'https://takeout.google.com/';

export interface GoogleInput {
  lists: GoogleList[];
  /** Short, plain notes about what was left out (never list contents). */
  notices: string[];
}

/**
 * CP27: the Google Maps side of "Import a list". The person exports their saved lists with Google Takeout
 * (Google's own export) and chooses the file here, or pastes Google Maps links. Everything is read on the
 * phone, off the main thread where possible: only the Saved folder's lists inside the archive are opened,
 * nothing is uploaded, and no Google account is connected. Reading can be stopped.
 */
export function GoogleImportInput({ onLoaded }: { onLoaded: (input: GoogleInput) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [links, setLinks] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const chooseFiles = async (files: File[]) => {
    setError(null);
    if (!files.length) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setReading(true);
    try {
      const result = await readGoogleFiles(files, controller.signal);
      if (controller.signal.aborted) return;
      onLoaded({ lists: result.lists, notices: reportNotices(result.report) });
    } catch (e) {
      if (e instanceof ReadCancelled || controller.signal.aborted) return;
      setError(e instanceof TakeoutError ? e.message : 'Couldn’t read that file. Make sure it’s the file Google Takeout made, and try again.');
    } finally {
      if (abort.current === controller) { abort.current = null; setReading(false); }
    }
  };
  const stopReading = () => { abort.current?.abort(); abort.current = null; setReading(false); };

  const reviewLinks = () => {
    const { list, unreadable } = readPastedLinks(links);
    if (!list.places.length) {
      setError(unreadable
        ? 'Afiyeat can’t read the place from these links. Short share links (maps.app.goo.gl) don’t include the place’s name; use Google Takeout instead.'
        : 'Paste one Google Maps link per line.');
      return;
    }
    setError(null);
    onLoaded({ lists: [list], notices: unreadable ? [`${unreadable} ${unreadable === 1 ? 'line' : 'lines'} couldn’t be read as a place and ${unreadable === 1 ? 'was' : 'were'} left out.`] : [] });
  };

  return (
    <div className="space-y-3" data-testid="google-import-input">
      <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
        <p className="font-medium text-foreground">From Google Maps</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          <li>Open Google Takeout and sign in to Google there.</li>
          <li>Tap “Deselect all”, then tick only <strong>Saved</strong> (your saved lists). Export once, as a .zip.</li>
          <li>When Google’s email arrives, download the file to Files on this iPhone and choose it below.</li>
        </ol>
        <a href={TAKEOUT_URL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1 font-medium text-primary">
          Open Google Takeout <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
        <p>The file is read on this phone. Only your saved lists inside it are opened; nothing is uploaded, and your Google account isn’t connected to Afiyeat.</p>
      </div>
      <label className="flex h-11 cursor-pointer items-center justify-center rounded-xl border bg-background text-sm font-medium active-press" aria-busy={reading}>
        <FileArchive className="mr-1.5 h-4 w-4" /> {reading ? 'Reading on this phone…' : 'Choose the Takeout file'}
        <input type="file" multiple accept=".zip,.csv,application/zip,application/x-zip-compressed,text/csv" className="sr-only" disabled={reading}
          aria-label="Choose the Google Takeout file" onChange={(e) => { void chooseFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </label>
      {reading && <Button variant="ghost" className="h-11 w-full rounded-xl" onClick={stopReading}>Stop reading</Button>}
      <p className="type-caption">The .zip, or one or more lists (.csv) from its Saved folder.</p>

      <details className="rounded-xl border px-3 py-2 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 font-medium"><Link2 className="h-4 w-4" aria-hidden />Or paste Google Maps links</summary>
        <p className="type-caption">One per line. Links from Google’s Maps URLs (with “api=1”) include the place’s name; short share links don’t, so use Takeout for those.</p>
        <Textarea value={links} onChange={(e) => setLinks(e.target.value)} rows={4} aria-label="Google Maps links" className="mt-2 text-base"
          placeholder="https://www.google.com/maps/search/?api=1&query=…" />
        <Button variant="outline" className="mt-2 h-11 w-full rounded-xl" disabled={!links.trim()} onClick={reviewLinks}>Review links</Button>
      </details>
      {error && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
