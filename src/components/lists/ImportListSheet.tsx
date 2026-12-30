import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { Check, ChevronLeft, ClipboardPaste, ExternalLink, FileText, Search, Trash2, TriangleAlert } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Bone, StaleNotice } from '@/components/loading/LoadStates';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { useGeoCatalog } from '@/hooks/useGeoCatalog';
import { GEO_KEY_BY_PRESET, suggestPlace } from '@/lib/geo/classify';
import { fetchAddDestinations } from '@/lib/addDestinations';
import { MORE_PRESETS, V2_PRESETS, type ListPresetDef } from '@/lib/listPresets';
import { compatibleDestinations, presetByKey } from '@/lib/quickSave';
import { MAX_INPUT_CHARS, MAX_ROWS, parseNotes, suggestPreset, type ParseResult } from '@/lib/notesImport/parse';
import {
  fetchDestinationStatuses,
  fetchExistingItems,
  markDuplicates,
  reviewRows,
  runImport,
  suggestMapping,
  summarize,
  summarizeExtras,
  GOOGLE_LINK_MAX,
  type ImportDestination,
  type ImportJob,
  type ImportRunState,
  type ReviewRow,
} from '@/lib/notesImport/importPlan';
import { GoogleImportInput, type GoogleInput } from '@/components/lists/GoogleImportInput';
import { ImportAppleMatch } from '@/components/lists/ImportAppleMatch';

const PRESETS: ListPresetDef[] = [...V2_PRESETS, ...MORE_PRESETS];
/** CP27: Google Maps lists hold places, so only list types for places on a map (not wines, beans or books). */
/** CP27: a few names, then a count, for the result's link notes. */
const linkNames = (jobs: { name: string }[]) => (jobs.length > 3 ? `${jobs.slice(0, 3).map((j) => j.name).join(', ')} and ${jobs.length - 3} more` : jobs.map((j) => j.name).join(', '));
const PLACE_PRESETS: ListPresetDef[] = PRESETS.filter((p) => p.config.show_location);
/** Rows drawn at once in a long Google review; search or filter to reach the rest (select all still covers them). */
const SHOWN_ROWS = 300;
export type ImportSource = 'notes' | 'google';
const MAX_FILE_BYTES = 200_000;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-0000-4000-8000-000000000000`;

type Step = 'input' | 'lists' | 'review' | 'importing' | 'result';

/** Read a chosen file on the device (never uploaded). */
function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

interface ImportListSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** CP27: where the list comes from (Apple Notes by default; "Import from Google Maps" opens on Google). */
  initialSource?: ImportSource;
}

/**
 * CP12: "Already have a list in Apple Notes? Bring it into Afiyeat."
 * Paste or choose a .md/.txt file → review (preset, destination, statuses, rows) → Import → results.
 * Everything before "Import N items" happens on the phone; nothing is written until then. The note
 * itself is never uploaded or logged, and all of this is forgotten on close, sign-out or account switch.
 */
export function ImportListSheet({ open, onOpenChange, initialSource = 'notes' }: ImportListSheetProps) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<Step>('input');
  const [text, setText] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [choosingPreset, setChoosingPreset] = useState(false);
  const [destKey, setDestKey] = useState<string>('new');
  const [newName, setNewName] = useState('');
  const [wishId, setWishId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [doneConfirmed, setDoneConfirmed] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [run, setRun] = useState<ImportRunState | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [stopping, setStopping] = useState(false);
  // CP27: Google Maps import (everything here stays on the phone until "Import").
  const [source, setSource] = useState<ImportSource>(initialSource);
  const [google, setGoogle] = useState<GoogleInput | null>(null);
  const [chosenLists, setChosenLists] = useState<Set<string>>(new Set());
  const [listFilter, setListFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [bringNotes, setBringNotes] = useState(false);
  const [keepLinks, setKeepLinks] = useState(true);
  const [matchingKey, setMatchingKey] = useState<string | null>(null);
  // CP27: how many of the shown rows are drawn; "Show more" reaches every one of them.
  const [shownRows, setShownRows] = useState(SHOWN_ROWS);
  const isGoogle = source === 'google';
  const initialSourceRef = useRef(initialSource);
  initialSourceRef.current = initialSource;
  const stopRequested = useRef(false);
  const busy = useRef(false);
  const newListId = useRef(newId());
  const openRef = useRef(open);
  const ownerRef = useRef(uid);
  openRef.current = open;

  const reset = () => {
    setStep('input'); setText(''); setInputError(null); setParsed(null); setRows([]); setPresetKey(null); setChoosingPreset(false);
    setDestKey('new'); setNewName(''); setWishId(null); setDoneId(null); setDoneConfirmed(false);
    setProgress({ done: 0, total: 0 }); setRun(null); setListFailed(false); setInterrupted(false);
    setSource(initialSourceRef.current); setGoogle(null); setChosenLists(new Set()); setListFilter('all'); setSearch('');
    setBringNotes(false); setKeepLinks(true); setMatchingKey(null); setShownRows(SHOWN_ROWS);
    newListId.current = newId();
  };
  // Opened from "Import from Google Maps": start on Google (only while nothing has been chosen yet).
  useEffect(() => {
    if (open && step === 'input' && !text && !google) setSource(initialSource);
  }, [open, initialSource]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sign-out or another account: forget the note and anything in progress at once.
  useEffect(() => {
    if (ownerRef.current !== uid) {
      ownerRef.current = uid;
      reset();
      if (!uid) onOpenChange(false);
    }
  }, [uid, onOpenChange]);
  // Closing forgets it too (a running import stops before its next row).
  useEffect(() => {
    if (!open && !busy.current) reset();
  }, [open]);

  const preset = presetByKey(presetKey);
  const suggested = useMemo(() => {
    const s = suggestPreset(parsed?.title ?? null);
    return isGoogle && s && !PLACE_PRESETS.some((p) => p.key === s) ? null : s;
  }, [parsed, isGoogle]);
  const presetChoices = isGoogle ? PLACE_PRESETS : PRESETS;

  const destinations = useQuery({
    queryKey: ['import-destinations', uid],
    queryFn: () => fetchAddDestinations(uid!),
    enabled: open && !!uid && step === 'review',
  });
  const compatible = useMemo(() => (preset ? compatibleDestinations(destinations.data, preset.key, []) : []), [destinations.data, preset]);
  const dest: ImportDestination | null = useMemo(() => {
    if (!preset) return null;
    if (destKey === 'new') return { kind: 'new', preset, name: newName.trim() || preset.suggestedName };
    const d = compatible.find((c) => c.key === destKey);
    if (!d) return null;
    return d.kind === 'restaurants' ? { kind: 'restaurants' } : d.kind === 'custom' ? { kind: 'custom', list: d.list } : null;
  }, [preset, destKey, compatible, newName]);
  // A destination that no longer fits the preset goes back to "new list".
  useEffect(() => {
    if (destKey !== 'new' && preset && !compatible.some((c) => c.key === destKey)) setDestKey('new');
  }, [compatible, destKey, preset]);

  const destInfo = useQuery({
    queryKey: ['import-destination-info', uid, presetKey, destKey, isGoogle],
    queryFn: async () => {
      // CP27: a Google import also reads the places' kept Google Maps links, to recognise the same place.
      const [statuses, existing] = await Promise.all([fetchDestinationStatuses(dest!), fetchExistingItems(dest!, uid!, null, { withLinks: isGoogle })]);
      return { statuses, existing };
    },
    enabled: open && !!uid && step === 'review' && !!dest,
    staleTime: 0,
  });
  const statuses = useMemo(() => destInfo.data?.statuses ?? [], [destInfo.data]);
  const existing = useMemo(() => destInfo.data?.existing ?? [], [destInfo.data]);

  // New statuses or destination: suggest the mapping again (checked items always need re-confirming).
  useEffect(() => {
    if (!destInfo.data) return;
    const m = suggestMapping(destInfo.data.statuses, preset);
    setWishId(m.wishId);
    setDoneId(m.doneSuggestionId);
    setDoneConfirmed(false);
    setRows((rs) => markDuplicates(rs, destInfo.data!.existing));
  }, [destInfo.data, preset]);

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  const pasteFromClipboard = async () => {
    // Only when tapped; the clipboard is never read otherwise.
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) setText(clip.slice(0, MAX_INPUT_CHARS + 1));
      else setInputError('The clipboard is empty. Copy your note first.');
    } catch {
      setInputError("Couldn't read the clipboard here. Long-press the box and choose Paste.");
    }
  };
  const chooseFile = async (file: File | undefined) => {
    setInputError(null);
    if (!file) return;
    if (!/\.(md|markdown|txt)$/i.test(file.name) && !/^text\//.test(file.type)) {
      setInputError('Choose a Markdown (.md) or text (.txt) file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setInputError('That file is too large. Import up to about 200 KB at a time.');
      return;
    }
    setText(await readFileText(file));
  };
  const review = () => {
    const result = parseNotes(text);
    if (result.rows.length === 0) {
      setInputError(text.trim() ? "Couldn't find any items in that text." : 'Paste a list or choose a file first.');
      return;
    }
    setInputError(null);
    setParsed(result);
    setRows(reviewRows(result.rows, []));
    setNewName(result.title ?? '');
    setPresetKey(null); // suggested, never chosen for the person
    setStep('review');
  };

  // CP27: Google Maps lists read from Takeout (or pasted links).
  const googleLoaded = (input: GoogleInput) => {
    setGoogle(input);
    const keys = new Set(input.lists.filter((l) => l.places.length).map((l) => l.key));
    setChosenLists(keys);
    if (input.lists.length === 1) reviewGoogle(input, keys);
    else setStep('lists');
  };
  const reviewGoogle = (input: GoogleInput, keys: Set<string>) => {
    const lists = input.lists.filter((l) => keys.has(l.key));
    const parsedRows = lists.flatMap((l) => l.places).map((p, i) => ({
      key: p.key, line: i + 1, kind: 'item' as const, name: p.name, address: null, checked: null,
      link: p.link, sourceList: p.listName, sourceNote: p.note,
    }));
    if (!parsedRows.length) return;
    const title = lists.length === 1 ? lists[0].name : null;
    setParsed({ title, titleRow: null, rows: parsedRows, overflow: 0, truncated: false });
    // Saved places are places to try: nothing is ever treated as visited unless the person says so below.
    setRows(reviewRows(parsedRows, []));
    setNewName(title ?? '');
    setPresetKey(null);
    setListFilter('all');
    setSearch('');
    setDoneConfirmed(false);
    setStep('review');
  };

  // ---------------------------------------------------------------------------
  // Review edits
  // ---------------------------------------------------------------------------
  const update = (key: string, patch: Partial<ReviewRow>) => setRows((rs) => markDuplicates(rs.map((r) => (r.key === key ? { ...r, ...patch } : r)), existing));
  const restoreTitle = () => {
    const t = parsed?.titleRow;
    if (!t) return;
    setRows((rs) => markDuplicates([{ ...t, selected: true, duplicate: null }, ...rs.filter((r) => r.key !== t.key)], existing));
  };
  const remove = (key: string) => setRows((rs) => markDuplicates(rs.filter((r) => r.key !== key), existing));
  const chosen = rows.filter((r) => r.selected && r.name.trim());
  // CP27: search and filter a long Google review; "select all" acts on what's shown by them.
  const visibleRows = useMemo(() => {
    if (!isGoogle) return rows;
    const q = search.trim().toLocaleLowerCase();
    return rows.filter((r) => (listFilter === 'all' || r.sourceList === listFilter)
      && (!q || r.name.toLocaleLowerCase().includes(q) || (r.sourceNote ?? '').toLocaleLowerCase().includes(q)));
  }, [rows, isGoogle, search, listFilter]);
  const setVisibleSelected = (selected: boolean) => {
    const keys = new Set(visibleRows.map((r) => r.key));
    setRows((rs) => markDuplicates(rs.map((r) => (keys.has(r.key) ? { ...r, selected, touched: true } : r)), existing));
  };
  const sourceLists = useMemo(() => [...new Set(rows.map((r) => r.sourceList).filter(Boolean))] as string[], [rows]);
  const notesCount = chosen.filter((r) => r.sourceNote).length;
  const linksCount = chosen.filter((r) => r.link).length;
  const notesAllowed = dest?.kind === 'restaurants' ? true : dest?.kind === 'custom' ? !!dest.list.show_notes : !!preset?.config.show_notes;
  const linksAllowed = !!dest && dest.kind !== 'restaurants';
  // CP26: a place for each row whose name names one (Cuisine, Origin, Region or Country). Shown in the
  // review and added only for rows the person leaves ticked; untick to leave a row's place empty.
  const geoKey = preset ? GEO_KEY_BY_PRESET[preset.key] : undefined;
  const geoCat = useGeoCatalog(!!geoKey);
  const [geoDeclined, setGeoDeclined] = useState<Set<string>>(new Set());
  const geoFor = useMemo(() => {
    const out = new Map<string, { label: string; reason: string }>();
    if (!geoCat || !preset || !geoKey) return out;
    for (const r of rows) {
      const s = suggestPlace(geoCat, { preset: preset.key, name: r.name, values: {} });
      if (s) out.set(r.key, { label: s.place.label, reason: s.reason });
    }
    return out;
  }, [geoCat, preset, geoKey, rows]);
  const geoAccepted = (key: string) => (geoFor.has(key) && !geoDeclined.has(key) ? geoFor.get(key)!.label : undefined);
  const geoFieldName = preset ? ({ restaurants: 'Cuisine', coffee_beans: 'Origin', wines: 'Region', travel: 'Country or region' } as Record<string, string>)[preset.key] : undefined;
  const checkedCount = chosen.filter((r) => r.checked).length;
  const doneOk = !doneConfirmed || !!doneId;
  const canImport = !!preset && !!dest && !!wishId && chosen.length > 0 && doneOk && !destInfo.isLoading && (destKey !== 'new' || !!(newName.trim() || preset.suggestedName));

  // ---------------------------------------------------------------------------
  // Import
  // ---------------------------------------------------------------------------
  const execute = async (state: ImportRunState) => {
    if (busy.current || !uid || !dest) return;
    busy.current = true;
    const owner = uid;
    stopRequested.current = false;
    setStep('importing');
    setListFailed(false);
    setCheckFailed(false);
    setInterrupted(false);
    const total = state.jobs.filter((j) => j.outcome === 'pending' || j.outcome === 'failed').length;
    setProgress({ done: 0, total });
    const result = await runImport(state, {
      userId: owner,
      dest,
      newListId: newListId.current,
      concurrency: 3,
      onProgress: (done, t) => setProgress({ done, total: t }),
      shouldContinue: () => openRef.current && ownerRef.current === owner && !stopRequested.current,
    });
    busy.current = false;
    if (ownerRef.current !== owner) return; // another account now: nothing to show
    if (!openRef.current) { reset(); return; } // closed while running: nothing kept
    setRun({ ...result.state, jobs: [...result.state.jobs] });
    setListFailed(result.status === 'list-failed');
    setCheckFailed(result.status === 'check-failed');
    setStopping(false);
    setInterrupted(result.status === 'stopped');
    setStep('result');
    void queryClient.invalidateQueries({ queryKey: ['custom_lists', owner] });
    void queryClient.invalidateQueries({ queryKey: ['custom_list_item_counts', owner] });
    void queryClient.invalidateQueries({ queryKey: ['explore-my-saved', owner] });
  };
  const start = () => {
    if (!canImport) return;
    const jobs: ImportJob[] = chosen.map((r) => ({
      key: r.key,
      name: r.name.trim(),
      address: r.address?.trim() || null,
      // Ticked items go to the completed status only when the person confirmed that mapping. CP27: a place
      // saved in Google Maps is a place to try unless the person said they've been to the selected places.
      statusId: (isGoogle ? doneConfirmed : r.checked && doneConfirmed) && doneId ? doneId : wishId!,
      ...(isGoogle && bringNotes && notesAllowed && r.sourceNote ? { notes: r.sourceNote } : {}),
      ...(isGoogle && keepLinks && linksAllowed && r.link ? { googleLink: r.link } : {}),
      ...(r.picked?.applePlaceId ? { picked: { applePlaceId: r.picked.applePlaceId, appleAddress: r.picked.appleAddress } } : {}),
      outcome: 'pending',
      // CP15: fixed now, so a retry can tell whether an uncertain earlier write landed.
      rowId: newId(),
      ...(geoAccepted(r.key) ? { geo: geoAccepted(r.key) } : {}),
    }));
    void execute({ createdListId: run?.createdListId ?? null, jobs });
  };
  const retryFailed = () => run && void execute(run);

  const summary = run ? summarize(run.jobs) : null;
  const extras = run && isGoogle ? summarizeExtras(run.jobs) : null;
  const createdOrExistingListId = dest?.kind === 'custom' ? dest.list.id : run?.createdListId ?? null;

  // ---------------------------------------------------------------------------
  return (
    <Sheet open={open} onOpenChange={(o) => step !== 'importing' && onOpenChange(o)}>
      <SheetContent side="bottom" className="flex max-h-[92dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted" aria-hidden />

        {step === 'input' && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-4" data-testid="import-input">
            <SheetTitle className="type-title">Import a list</SheetTitle>
            <SheetDescription>{isGoogle ? 'Bring your saved places from Google Maps into Afiyeat.' : 'Already have a list in Apple Notes? Bring it into Afiyeat.'}</SheetDescription>
            {/* CP27: where the list comes from. */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Import from">
              {([['notes', 'Apple Notes'], ['google', 'Google Maps']] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={source === k} onClick={() => { setSource(k); setInputError(null); }}
                  className={cn('min-h-11 rounded-lg text-sm font-medium active-press', source === k ? 'bg-background shadow-sm' : 'text-muted-foreground')}>
                  {label}
                </button>
              ))}
            </div>
            {isGoogle ? <GoogleImportInput onLoaded={googleLoaded} /> : <>
            <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">From Apple Notes</p>
              <p className="mt-1">Open the note, select the list (or tap and hold, then Select All), tap Copy, then paste it below. Where your Notes app offers Share › Export as Markdown, you can choose that file instead.</p>
              <p className="mt-1">Bullets, numbers and checklists all work. Your note stays exactly as it is, and it stays on this phone until you choose what to import.</p>
            </div>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder={'Restaurants to try\n\n- Monteverde\n- Bavette’s\n- Aba'}
              aria-label="Your list"
              className="text-base"
            />
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => void pasteFromClipboard()}>
                <ClipboardPaste className="mr-1.5 h-4 w-4" /> Paste
              </Button>
              <label className="flex h-11 cursor-pointer items-center justify-center rounded-xl border bg-background text-sm font-medium active-press">
                <FileText className="mr-1.5 h-4 w-4" /> Choose a file
                <input type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" className="sr-only" aria-label="Choose a Markdown or text file" onChange={(e) => void chooseFile(e.target.files?.[0])} />
              </label>
            </div>
            {text.length > MAX_INPUT_CHARS && <p className="text-xs text-muted-foreground">Only the first {MAX_INPUT_CHARS.toLocaleString()} characters will be read.</p>}
            {inputError && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{inputError}</p>}
            <Button className="h-12 w-full rounded-xl text-base font-semibold" onClick={review} disabled={!text.trim()}>Review</Button>
            </>}
          </div>
        )}

        {step === 'lists' && google && (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="import-google-lists">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Back" className="-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press" onClick={() => setStep('input')}>
                <ChevronLeft className="h-5 w-5" />
              </button>
              <SheetTitle className="type-title">Choose lists</SheetTitle>
            </div>
            <SheetDescription>{google.lists.length} saved lists found. Choose which to review; you can pick single places next.</SheetDescription>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pb-3 pt-2">
              {google.notices.map((n) => <p key={n} className="rounded-xl bg-[hsl(var(--warning-surface))] px-3 py-2 text-xs">{n}</p>)}
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" className="h-11" onClick={() => setChosenLists(new Set(google.lists.filter((l) => l.places.length).map((l) => l.key)))}>Select all</Button>
                <Button variant="ghost" size="sm" className="h-11" disabled={!chosenLists.size} onClick={() => setChosenLists(new Set())}>Deselect all</Button>
              </div>
              <ul className="space-y-1.5">
                {google.lists.map((l) => (
                  <li key={l.key}>
                    <label className={cn('flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2', !l.places.length && 'opacity-60')}>
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" disabled={!l.places.length}
                        checked={chosenLists.has(l.key)} aria-label={`Review ${l.name}`}
                        onChange={(e) => setChosenLists((c) => { const n = new Set(c); if (e.target.checked) n.add(l.key); else n.delete(l.key); return n; })} />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-medium">{l.name}</span>
                        <span className="block type-caption">
                          {l.places.length} {l.places.length === 1 ? 'place' : 'places'}
                          {l.notPlaces > 0 ? ` · ${l.notPlaces} saved ${l.notPlaces === 1 ? 'item isn’t a place' : 'items aren’t places'} (not imported)` : ''}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div className="shrink-0 border-t pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
              <Button className="h-12 w-full rounded-xl text-base font-semibold" disabled={!chosenLists.size} onClick={() => reviewGoogle(google, chosenLists)}>
                Review {google.lists.filter((l) => chosenLists.has(l.key)).reduce((n, l) => n + l.places.length, 0)} places
              </Button>
            </div>
          </div>
        )}

        {step === 'review' && parsed && (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="import-review">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Back" className="-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press" onClick={() => setStep(isGoogle && (google?.lists.length ?? 0) > 1 ? 'lists' : 'input')}>
                <ChevronLeft className="h-5 w-5" />
              </button>
              <SheetTitle className="type-title">Review {rows.length} {isGoogle ? (rows.length === 1 ? 'place' : 'places') : rows.length === 1 ? 'line' : 'lines'}</SheetTitle>
            </div>
            <SheetDescription className="sr-only">Choose a list type and destination, check the items, then import.</SheetDescription>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pb-3 pt-2">
              {isGoogle && google?.lists.length === 1 && google.notices.map((n) => <p key={n} className="rounded-xl bg-[hsl(var(--warning-surface))] px-3 py-2 text-xs">{n}</p>)}
              {(parsed.overflow > 0 || parsed.truncated) && (
                <p className="rounded-xl bg-[hsl(var(--warning-surface))] px-3 py-2 text-xs">
                  Only the first {MAX_ROWS} lines are shown{parsed.overflow > 0 ? ` (${parsed.overflow} more not included)` : ''}. Import the rest separately.
                </p>
              )}

              {/* CP15: the first line became the list name; if it was really an item, put it back. */}
              {parsed.titleRow && !rows.some((r) => r.key === parsed.titleRow!.key) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs" data-testid="import-title-row">
                  <span className="min-w-0">“{parsed.title}” was used as the list name.</span>
                  <button type="button" className="-my-3.5 shrink-0 py-3.5 font-medium text-primary" onClick={restoreTitle}>Import it as an item too</button>
                </div>
              )}

              <section className="space-y-2" aria-label="List type">
                <p className="text-sm font-medium">List type</p>
                {suggested && !presetKey && (
                  <p className="text-xs text-muted-foreground">“{parsed.title}” looks like {presetByKey(suggested)?.label}. Tap it to use it, or choose another.</p>
                )}
                {!suggested && !presetKey && <p className="text-xs text-muted-foreground">What kind of list is this?</p>}
                {isGoogle && !presetKey && <p className="text-xs text-muted-foreground">Google Maps lists hold places, so only list types for places are offered.</p>}
                {preset && !choosingPreset ? (
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 rounded-full border border-primary bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"><span aria-hidden>{preset.icon}</span>{preset.label}</span>
                    <button type="button" className="-mx-1.5 -my-3.5 px-1.5 py-3.5 text-sm font-medium text-primary" onClick={() => setChoosingPreset(true)}>Change</button>
                  </div>
                ) : (
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="List type">
                  {presetChoices.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      role="radio"
                      aria-checked={presetKey === p.key}
                      onClick={() => { setPresetKey(p.key); setChoosingPreset(false); }}
                      className={cn(
                        'flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium active-press',
                        presetKey === p.key ? 'border-primary bg-primary text-primary-foreground' : p.key === suggested ? 'border-primary/60 bg-primary/5' : 'bg-card',
                      )}
                    >
                      <span aria-hidden>{p.icon}</span>{p.label}{p.key === suggested && presetKey !== p.key ? ' · suggested' : ''}
                    </button>
                  ))}
                </div>
                )}
              </section>

              {preset && (
                <section className="space-y-2" aria-label="Destination">
                  <p className="text-sm font-medium">Import into</p>
                  <select className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm" value={destKey} onChange={(e) => setDestKey(e.target.value)} aria-label="Destination list">
                    <option value="new">New {preset.label} list</option>
                    {compatible.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                  </select>
                  {/* CP20: say when your lists couldn't be loaded, rather than offering only "New list". */}
                  {destinations.isLoading && <Bone className="h-3 w-40" />}
                  {destinations.isError && (
                    <StaleNotice message="Couldn’t load your lists to import into." onRetry={() => void destinations.refetch()} />
                  )}
                  {destKey === 'new' && (
                    <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={preset.suggestedName} maxLength={60} aria-label="New list name" className="h-11 rounded-xl" />
                  )}
                  {destKey === 'new' && <p className="text-xs text-muted-foreground">A private {preset.label} list with the usual settings. You can change it later in List settings.</p>}
                </section>
              )}

              {preset && dest && (
                <section className="space-y-2" aria-label="Statuses">
                  <p className="text-sm font-medium">Statuses</p>
                  {destInfo.isLoading ? (
                    <Bone className="h-11 w-full rounded-lg" />
                  ) : destInfo.isError ? (
                    <StaleNotice message="Couldn’t load this list’s statuses." onRetry={() => void destInfo.refetch()} />
                  ) : (
                    <>
                      <label className="flex items-center justify-between gap-2 text-sm">
                        <span>Items</span>
                        <select className="h-11 max-w-[60%] rounded-lg border border-input bg-card px-2 text-sm" value={wishId ?? ''} onChange={(e) => setWishId(e.target.value || null)} aria-label="Status for items">
                          {!wishId && <option value="">Choose a status</option>}
                          {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      </label>
                      {isGoogle && (
                        <div className="space-y-1.5 rounded-xl border p-2.5" data-testid="import-google-done">
                          <label className="flex min-h-11 items-center gap-2.5 text-sm">
                            <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={doneConfirmed} onChange={(e) => setDoneConfirmed(e.target.checked)} aria-label="I've been to the selected places" />
                            <span>I’ve been to the selected places</span>
                          </label>
                          {doneConfirmed && (
                            <select className="h-11 w-full rounded-lg border border-input bg-card px-2 text-sm" value={doneId ?? ''} onChange={(e) => setDoneId(e.target.value || null)} aria-label="Status for places you've been to">
                              {!doneId && <option value="">Choose the done status</option>}
                              {statuses.filter((s) => s.id !== wishId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                          )}
                          <p className="text-xs text-muted-foreground">{doneConfirmed
                            ? 'No visit date is added. To keep places you haven’t been to as places to try, import them separately.'
                            : 'Google Maps doesn’t say whether you’ve been, so these are imported as places to try.'}</p>
                        </div>
                      )}
                      {!isGoogle && checkedCount > 0 && (
                        <div className="space-y-1.5 rounded-xl border p-2.5">
                          <label className="flex min-h-11 items-center gap-2.5 text-sm">
                            <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={doneConfirmed} onChange={(e) => setDoneConfirmed(e.target.checked)} aria-label="Mark ticked items as done" />
                            <span>{checkedCount} ticked {checkedCount === 1 ? 'item' : 'items'}: mark as done</span>
                          </label>
                          {doneConfirmed && (
                            <select className="h-11 w-full rounded-lg border border-input bg-card px-2 text-sm" value={doneId ?? ''} onChange={(e) => setDoneId(e.target.value || null)} aria-label="Status for ticked items">
                              {!doneId && <option value="">Choose the done status</option>}
                              {statuses.filter((s) => s.id !== wishId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                          )}
                          {!doneConfirmed && <p className="text-xs text-muted-foreground">Left off, ticked items are imported like the rest.</p>}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {isGoogle && preset && dest && (notesCount > 0 || linksCount > 0) && (
                <section className="space-y-1.5" aria-label="From Google Maps" data-testid="import-google-options">
                  <p className="text-sm font-medium">From Google Maps</p>
                  {notesCount > 0 && (
                    <label className="flex min-h-11 items-start gap-2.5 text-sm">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={bringNotes && notesAllowed} disabled={!notesAllowed}
                        onChange={(e) => setBringNotes(e.target.checked)} aria-label="Bring my Google Maps notes along" />
                      <span>Bring my notes along ({notesCount})
                        <span className="block text-xs text-muted-foreground">{notesAllowed ? 'Your own notes from Google Maps, into each place’s Notes. Off unless you choose it.' : 'This list doesn’t show notes, so they stay in Google Maps.'}</span>
                      </span>
                    </label>
                  )}
                  {linksCount > 0 && (
                    <label className="flex min-h-11 items-start gap-2.5 text-sm">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={keepLinks && linksAllowed} disabled={!linksAllowed}
                        onChange={(e) => setKeepLinks(e.target.checked)} aria-label="Keep each place's Google Maps link" />
                      <span>Keep each place’s Google Maps link ({linksCount})
                        <span className="block text-xs text-muted-foreground">{linksAllowed
                          ? 'Kept in a “Google Maps” detail on each place (added to this list’s details), so the same place is recognised next time and opens straight in Google Maps.'
                          : 'My Restaurants has no detail for links, so they stay in Google Maps. Without them, importing the same Google list again recognises places by name and address only: a place you’ve renamed in Afiyeat would be offered again.'}</span>
                      </span>
                    </label>
                  )}
                </section>
              )}

              <section aria-label="Items" className="space-y-1.5">
                <p className="text-sm font-medium">{chosen.length} of {rows.length} selected</p>
                {isGoogle && (
                  <div className="space-y-2" data-testid="import-google-filter">
                    <div className="flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                        <Input value={search} onChange={(e) => { setSearch(e.target.value); setShownRows(SHOWN_ROWS); }} placeholder="Search places" aria-label="Search places" className="h-11 rounded-xl pl-9 text-base" />
                      </div>
                      {sourceLists.length > 1 && (
                        <select className="h-11 max-w-[45%] rounded-xl border border-input bg-card px-2 text-sm" value={listFilter} onChange={(e) => { setListFilter(e.target.value); setShownRows(SHOWN_ROWS); }} aria-label="Show places from">
                          <option value="all">All lists</option>
                          {sourceLists.map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button variant="secondary" size="sm" className="h-11" disabled={!visibleRows.length} onClick={() => setVisibleSelected(true)}>Select all ({visibleRows.length})</Button>
                      <Button variant="ghost" size="sm" className="h-11" disabled={!visibleRows.some((r) => r.selected)} onClick={() => setVisibleSelected(false)}>Deselect all</Button>
                    </div>
                    {visibleRows.length > shownRows && <p className="text-xs text-muted-foreground">Showing {shownRows.toLocaleString()} of {visibleRows.length.toLocaleString()}. “Show more” below, or search.</p>}
                    {!visibleRows.length && <p className="py-4 text-center text-sm text-muted-foreground">No places match.</p>}
                  </div>
                )}
                <ul className="space-y-1.5">
                  {(isGoogle ? visibleRows.slice(0, shownRows) : rows).map((r) => (
                    <li key={r.key} className={cn('rounded-xl border p-2', !r.selected && 'opacity-70')} data-testid="import-row">
                      <div className="flex items-center gap-2">
                        <label className="-my-1 -ml-1 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center">
                          <input type="checkbox" checked={r.selected} onChange={(e) => update(r.key, { selected: e.target.checked, touched: true })} aria-label={`Import ${r.name || 'this line'}`} className="h-5 w-5 accent-[hsl(var(--primary))]" />
                        </label>
                        <Input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} maxLength={200} aria-label={`Name on line ${r.line}`} className="h-11 min-w-0 flex-1 rounded-lg text-sm" />
                        <button type="button" aria-label={`Remove line ${r.line}`} className="-mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground active-press" onClick={() => remove(r.key)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {geoFor.has(r.key) && geoFieldName && (
                        <label className="mt-1 flex items-center gap-2 pl-7 text-xs" data-testid="import-geo">
                          <input
                            type="checkbox"
                            checked={!geoDeclined.has(r.key)}
                            onChange={(e) => setGeoDeclined((d) => { const n = new Set(d); if (e.target.checked) n.delete(r.key); else n.add(r.key); return n; })}
                            aria-label={`Add ${geoFieldName}: ${geoFor.get(r.key)!.label} to ${r.name}`}
                            className="h-4 w-4 accent-[hsl(var(--primary))]"
                          />
                          <span>🌍 {geoFieldName}: {geoFor.get(r.key)!.label} <span className="text-muted-foreground">· suggested from the name</span></span>
                        </label>
                      )}
                      {isGoogle && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-7 type-caption" data-testid="import-google-row">
                          {sourceLists.length > 1 && r.sourceList && <span>{r.sourceList}</span>}
                          {r.link && (
                            <a href={r.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-0.5 font-medium text-primary">
                              Google Maps <ExternalLink className="h-3 w-3" aria-hidden /><span className="sr-only"> for {r.name}</span>
                            </a>
                          )}
                          {r.picked ? (
                            <span className="inline-flex items-center gap-1 text-foreground" data-testid="import-apple-picked">
                              <Check className="h-3.5 w-3.5 text-primary" aria-hidden />Apple Maps: {r.picked.name}{r.picked.appleAddress ? ` · ${r.picked.appleAddress}` : ''}
                              <button type="button" className="ml-1 font-medium text-primary" onClick={() => update(r.key, { picked: null })}>Remove</button>
                            </span>
                          ) : matchingKey !== r.key && (
                            <button type="button" className="inline-flex min-h-8 items-center font-medium text-primary" onClick={() => setMatchingKey(r.key)}>Find on Apple Maps</button>
                          )}
                        </div>
                      )}
                      {isGoogle && matchingKey === r.key && (
                        <ImportAppleMatch name={r.name} onCancel={() => setMatchingKey(null)}
                          onPick={(picked) => { update(r.key, { picked }); setMatchingKey(null); }} />
                      )}
                      {isGoogle && r.link && r.link.length > GOOGLE_LINK_MAX && keepLinks && linksAllowed && (
                        <p className="mt-0.5 pl-7 type-caption text-[hsl(var(--warning))]">This link is too long to keep (over {GOOGLE_LINK_MAX.toLocaleString()} characters); the place still imports.</p>
                      )}
                      {isGoogle && r.sourceNote && (
                        <p className="mt-0.5 line-clamp-2 pl-7 type-caption">📝 {r.sourceNote}{!bringNotes ? ' · not imported unless you bring notes along' : ''}</p>
                      )}
                      {isGoogle && r.duplicate === 'similar' && !r.picked && (
                        <Input value={r.address ?? ''} onChange={(e) => update(r.key, { address: e.target.value || null })} maxLength={200}
                          placeholder="Add its address to keep both" aria-label={`Address for ${r.name}`} className="mt-1 ml-7 h-10 w-[calc(100%-1.75rem)] rounded-lg text-sm" />
                      )}
                      {(r.checked !== null || r.address || r.note || r.duplicate) && (
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 pl-7 type-caption">
                          {r.checked === true && <span>☑ ticked</span>}
                          {r.checked === false && <span>☐ not ticked</span>}
                          {r.address && !(isGoogle && r.duplicate === 'similar') && <span>📍 {r.address}</span>}
                          {r.note && <span>{r.note}</span>}
                          {r.duplicate === 'existing' && <span className="text-[hsl(var(--warning))]">Already in this list · skipped</span>}
                          {r.duplicate === 'pasted' && <span className="text-[hsl(var(--warning))]">Repeated above · skipped</span>}
                          {r.duplicate === 'similar' && <span className="text-[hsl(var(--warning))]">{isGoogle
                            ? 'Same name as another place · add its address or find it on Apple Maps to keep both'
                            : 'Same name, different address · check'}</span>}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {isGoogle && visibleRows.length > shownRows && (
                  <Button variant="outline" className="h-11 w-full rounded-xl" onClick={() => setShownRows((n) => n + SHOWN_ROWS)}>
                    Show more ({(visibleRows.length - shownRows).toLocaleString()} more)
                  </Button>
                )}
              </section>
            </div>
            <div className="shrink-0 border-t pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
              {!preset && <p className="mb-2 text-center text-xs text-muted-foreground">Choose a list type to continue.</p>}
              {preset && dest && !wishId && !destInfo.isLoading && <p className="mb-2 text-center text-xs text-muted-foreground">Choose a status for the items.</p>}
              <Button className="h-12 w-full rounded-xl text-base font-semibold" disabled={!canImport} onClick={start}>
                Import {chosen.length} {chosen.length === 1 ? 'item' : 'items'}
              </Button>
            </div>
          </div>
        )}

        {step === 'importing' && (
          <div className="space-y-4 py-8 text-center" data-testid="import-progress" aria-live="polite">
            <SheetTitle className="type-title">Importing…</SheetTitle>
            <SheetDescription>{progress.done} of {progress.total}</SheetDescription>
            <div className="mx-auto h-2 w-full max-w-xs overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
            </div>
            {/* CP15: stopping never undoes anything; items already on their way may still be saved. */}
            <Button variant="outline" className="rounded-full" onClick={() => { stopRequested.current = true; setStopping(true); }} disabled={stopping}>
              {stopping ? 'Stopping…' : 'Stop'}
            </Button>
            <p className="text-xs text-muted-foreground">Stopping doesn’t remove items already imported, and items already being saved may still finish.</p>
          </div>
        )}

        {step === 'result' && run && summary && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-4" data-testid="import-result">
            <SheetTitle className="type-title">
              {listFailed ? 'The list couldn’t be created' : summary.failed || summary.pending ? 'Import incomplete' : 'Import complete'}
            </SheetTitle>
            <SheetDescription className="sr-only">Results of the import.</SheetDescription>
            {listFailed ? (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">Nothing was imported. Check your connection and try again; the list won’t be made twice.</p>
            ) : (<>
              <ul className="space-y-1 text-sm">
                <li><strong>{summary.imported}</strong> imported</li>
                {summary.duplicates > 0 && <li><strong>{summary.duplicates}</strong> already there, skipped</li>}
                {summary.failed > 0 && <li className="text-destructive"><strong>{summary.failed}</strong> failed</li>}
                {summary.pending > 0 && <li><strong>{summary.pending}</strong> not attempted</li>}
                {extras && extras.geoFailed > 0 && <li><strong>{extras.geoFailed}</strong> imported without the suggested place</li>}
              </ul>
              {/* CP27: every link that wasn't kept, and why. The places themselves were imported. */}
              {extras && extras.linkFailed > 0 && (
                <div className="mt-2 space-y-1 rounded-xl bg-[hsl(var(--warning-surface))] px-3 py-2 text-xs" data-testid="import-link-problems">
                  <p className="font-medium">{extras.linkFailed} imported without {extras.linkFailed === 1 ? 'its' : 'their'} Google Maps link</p>
                  {extras.linkProblems['too-long'].length > 0 && <p>{linkNames(extras.linkProblems['too-long'])}: the link is longer than {GOOGLE_LINK_MAX.toLocaleString()} characters, more than a detail holds.</p>}
                  {extras.linkProblems['field-unavailable'].length > 0 && <p>{linkNames(extras.linkProblems['field-unavailable'])}: this list’s “Google Maps” detail is hidden or can’t be added (a list holds up to 30 details). Your hidden details weren’t changed.</p>}
                  {extras.linkProblems['not-saved'].length > 0 && <p>{linkNames(extras.linkProblems['not-saved'])}: the link couldn’t be saved (the place’s details changed or are full, or the connection dropped).</p>}
                </div>
              )}
            </>)}
            {interrupted && (
              <p className="text-xs text-muted-foreground">
                The import stopped before finishing. Items that were already being saved when it stopped are counted above; nothing imported was removed.
              </p>
            )}
            {checkFailed && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                Couldn’t check what’s already in the list, so nothing was saved this time. Check your connection and try again.
              </p>
            )}
            {isGoogle && !listFailed && summary.duplicates > 0 && (
              <p className="text-xs text-muted-foreground">Places already in the list were left as they are: their notes, details and statuses weren’t changed.</p>
            )}
            {summary.failed > 0 && (
              <ul className="max-h-40 space-y-1 overflow-y-auto overscroll-contain rounded-xl border p-2 text-sm">
                {run.jobs.filter((j) => j.outcome === 'failed').map((j) => (
                  <li key={j.key} className="flex items-center gap-1.5"><TriangleAlert className="h-3.5 w-3.5 shrink-0 text-destructive" /><span className="truncate">{j.name}</span></li>
                ))}
              </ul>
            )}
            <div className="grid gap-2">
              {(listFailed || summary.failed > 0 || summary.pending > 0) && (
                <Button className="h-11 rounded-xl" onClick={retryFailed}>
                  {listFailed ? 'Try again' : `Retry ${summary.failed + summary.pending} ${summary.failed + summary.pending === 1 ? 'item' : 'items'}`}
                </Button>
              )}
              {createdOrExistingListId && !listFailed && (
                <Button variant="outline" className="h-11 rounded-xl" onClick={() => { onOpenChange(false); navigate(`/my-lists/${createdOrExistingListId}`); }}>Open the list</Button>
              )}
              {dest?.kind === 'restaurants' && <Button variant="outline" className="h-11 rounded-xl" onClick={() => { onOpenChange(false); navigate('/my-list'); }}>Open My Restaurants</Button>}
              <Button variant="ghost" className="h-11 rounded-xl" onClick={() => onOpenChange(false)}>Done</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
