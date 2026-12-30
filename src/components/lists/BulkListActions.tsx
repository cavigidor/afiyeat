import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Copy, FileDown, ListPlus, Map as MapIcon, Share2, Users } from 'lucide-react';
import { GoogleMapsExportDialog } from '@/components/lists/GoogleMapsExportDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useListSelection } from '@/hooks/useListSelection';
import { useFollowing } from '@/hooks/useFollowing';
import { useQuery } from '@/lib/screenQuery';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { blockedByContentFilter } from '@/lib/contentFilter';
import {
  CopyAccessLost, CopyReviewChanged, copySelectedItems, fetchBulkDestinations, reviewSelectedItems, visibleCopyStamp,
  type BulkSource, type CopyReview, type CopySelection,
} from '@/lib/copySelectedItems';
import { privateDetailsOff, selectedDocument, selectedDocumentPdf, selectedDocumentText, selectedPdfName, shareSelectedPdf, usesNativePdfShare, type DocumentItem } from '@/lib/selectedListDocument';
import { presetForIcon } from '@/lib/listPresets';
import { cardAddress } from '@/lib/appleMaps';
import { cn } from '@/lib/utils';
import { sharedListPath } from '@/lib/navigation';

type Selection<T extends DocumentItem> = ReturnType<typeof useListSelection<T>>;
type Action = 'share' | 'create' | 'add' | 'google';

export function SelectListButton({ active, disabled, onClick }: { active: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button variant="ghost" size="sm" className="h-11 gap-1.5 px-2" aria-pressed={active} disabled={disabled} onClick={onClick}>
    {!active && <CheckSquare className="h-4 w-4" aria-hidden />}
    {active ? 'Done' : 'Select'}
  </Button>;
}

export function SelectableListItems<T extends DocumentItem>({ selection, status, grid = false, showLocation = false }: {
  selection: Selection<T>; status: string; grid?: boolean; showLocation?: boolean;
}) {
  const scope = selection.allStatuses ? 'All statuses' : status;
  return (
    <section aria-label="Select list items" className="space-y-3 motion-safe:animate-in motion-safe:fade-in-0">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
        <div>
          <label className="sr-only" htmlFor="bulk-status-scope">Selection scope</label>
          <select id="bulk-status-scope" value={selection.allStatuses ? 'all' : 'current'}
            onChange={(event) => selection.setAllStatuses(event.target.value === 'all')}
            className="min-h-11 max-w-full rounded-md bg-card text-sm font-medium">
            <option value="current">Current status · {status}</option>
            <option value="all">All statuses</option>
          </select>
          <p className="type-meta">{selection.visible.length} matching · {scope}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="secondary" size="sm" className="h-11" disabled={!selection.visible.length} onClick={selection.selectAll}>
            Select All ({selection.visible.length})
          </Button>
          <Button variant="ghost" size="sm" className="h-11" disabled={!selection.selected.length} onClick={selection.deselectAll}>Deselect All</Button>
        </div>
      </div>
      <p className="sr-only" role="status">{selection.selected.length} items selected</p>
      {!selection.visible.length && <p className="px-3 py-8 text-center text-muted-foreground">No matching items in this scope.</p>}
      <ul className={cn('grid gap-1.5', grid && 'sm:grid-cols-2 lg:grid-cols-3')}>
        {selection.visible.map((item) => (
          <li key={item.id}>
            <label className={cn('flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2 hover:bg-muted/60',
              selection.ids.has(item.id) && 'border-primary/20 bg-primary/5')}>
              <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={selection.ids.has(item.id)} onChange={() => selection.toggle(item.id)} />
              <span className="min-w-0 break-words text-sm font-medium">
                {item.name}
                {showLocation && cardAddress(item) && <span className="block type-meta">{cardAddress(item)}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BulkListActions<T extends DocumentItem>({
  selection, source, viewer, recheck,
}: { selection: Selection<T>; source: BulkSource; viewer: string; recheck: (ids: string[]) => Promise<T[]> }) {
  const [dialog, setDialog] = useState<{ action: Action; selection: string } | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const fingerprint = [...selection.ids].sort().join(',');
  const action = dialog?.selection === fingerprint ? dialog.action : null;
  useLayoutEffect(() => {
    if (!selection.enabled || dialog?.selection !== fingerprint) setDialog(null);
  }, [selection.enabled, fingerprint, dialog?.selection]);
  const count = selection.selected.length;
  if (!selection.enabled || !count) return null;
  return <>
    <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-40 border-t bg-background md:bottom-0 motion-safe:animate-in motion-safe:slide-in-from-bottom-2">
      <div className="container px-3 py-1.5 sm:px-6">
        <p className="mb-1 text-sm font-medium">{count} selected</p>
        <div className={cn('grid gap-1.5', source.showLocation ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
          <Button variant="secondary" className="min-h-11 min-w-0 gap-1 whitespace-normal px-1.5 text-xs sm:text-sm" onClick={(event) => { opener.current = event.currentTarget; setDialog({ action: 'share', selection: fingerprint }); }}>
            <Share2 className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />Share
          </Button>
          <Button variant="secondary" className="min-h-11 min-w-0 gap-1 whitespace-normal px-1.5 text-xs sm:text-sm" onClick={(event) => { opener.current = event.currentTarget; setDialog({ action: 'create', selection: fingerprint }); }}>
            <Users className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />Create shared list
          </Button>
          <Button variant="secondary" className="min-h-11 min-w-0 gap-1 whitespace-normal px-1.5 text-xs sm:text-sm" onClick={(event) => { opener.current = event.currentTarget; setDialog({ action: 'add', selection: fingerprint }); }}>
            <ListPlus className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />Add to shared list
          </Button>
          {/* CP27: places only (lists of things such as wines or books have nothing to open in a map). */}
          {source.showLocation && (
            <Button variant="secondary" className="min-h-11 min-w-0 gap-1 whitespace-normal px-1.5 text-xs sm:text-sm" onClick={(event) => { opener.current = event.currentTarget; setDialog({ action: 'google', selection: fingerprint }); }}>
              <MapIcon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />Open in Google Maps
            </Button>
          )}
        </div>
      </div>
    </div>
    {action === 'google' && <GoogleMapsExportDialog key={`${viewer}|${source.id}|google|${fingerprint}`}
      source={source} items={selection.selected} viewer={viewer} onClose={() => { setDialog(null); opener.current?.focus(); }} />}
    {action && action !== 'google' && <BulkActionDialog key={`${viewer}|${source.id}|${action}|${[...selection.ids].sort().join(',')}`}
      action={action} source={source} viewer={viewer} items={selection.selected} recheck={recheck}
      dismiss={() => setDialog(null)} restoreFocus={() => opener.current?.focus()} />}
  </>;
}

function BulkActionDialog<T extends DocumentItem>({ action, source, viewer, items, recheck, dismiss, restoreFocus }: {
  action: Exclude<Action, 'google'>; source: BulkSource; viewer: string; items: T[];
  recheck: (ids: string[]) => Promise<T[]>; dismiss: () => void; restoreFocus: () => void;
}) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const friends = useFollowing(action === 'create' ? viewer : undefined);
  const destinations = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['cp24_destinations', viewer, source.icon, source.id],
    queryFn: () => fetchBulkDestinations(viewer, source),
    enabled: action === 'add',
    retry: false,
  });
  const [name, setName] = useState('');
  const [friendId, setFriend] = useState('');
  const [destinationId, setDestination] = useState('');
  const [review, setReview] = useState<{
    plan: CopyReview;
    selection: CopySelection;
    stamp: string;
    partnerName: string;
    destinationChoiceName?: string;
  } | null>(null);
  const [reviewRequired, setReviewRequired] = useState(false);
  const [options, setOptions] = useState(privateDetailsOff);
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof copySelectedItems>> | null>(null);
  const live = useRef(false);
  const working = useRef(false);
  const request = useRef<string | null>(null);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const allowedOptions = { notes: options.notes && source.showNotes, ratings: options.ratings && source.showRating,
    addresses: options.addresses && source.showLocation };
  const forDocument = (rows: T[]) => rows.map((item) => source.showLocation ? item : { ...item, address: null });
  const document = selectedDocument(source.name, forDocument(items), viewer, allowedOptions);
  const friend = friends.data?.find((person) => person.user_id === friendId);
  const friendName = friend?.display_name || friend?.username;
  const chosen = destinations.data?.find((list) => list.id === destinationId);
  const partner = action === 'create' ? friend?.user_id : chosen?.partnerId;
  const stamp = visibleCopyStamp(source, items);
  const checkingDestination = action === 'add' && destinations.isLoading;
  const destinationAvailable = action !== 'add' || !!chosen;
  const localChange = !!review && (review.stamp !== stamp ||
    (action === 'add' && chosen?.name !== review.plan.destinationName && chosen?.name !== review.destinationChoiceName) ||
    (action === 'create' && !friend));
  const needsReview = reviewRequired || (localChange && !request.current);
  const missingItems = review ? review.selection.ids.length - review.plan.items.length : 0;
  const missingStatuses = review && action === 'add' ? review.plan.items.filter((item) => !item.target_label).length : 0;
  const hasOwned = items.some((item) => (item.added_by ?? item.user_id) === viewer);
  const title = action === 'share' ? 'Share selected items' : action === 'create' ? 'Create shared list' : 'Add to shared list';

  async function execute(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) {
      if (live.current && (failure as { name?: string }).name !== 'AbortError') {
        if (failure instanceof CopyReviewChanged) setReviewRequired(true);
        if (failure instanceof CopyAccessLost) {
          backToSelection();
          setDestination('');
          setFriend('');
          if (source.kind === 'shared') void client.invalidateQueries({ queryKey: ['shared_list', source.id] });
          if (action === 'add') void client.invalidateQueries({ queryKey: ['cp24_destinations', viewer] });
        }
        setError(failure instanceof Error ? failure.message : 'Couldn’t complete this action. Try again.');
      }
    } finally {
      working.current = false;
      if (live.current) setBusy(false);
    }
  }

  function exportItems(format: 'text' | 'pdf') {
    void execute(async () => {
      setCopied(false);
      setManualCopy(null);
      const confirmed = recheck(items.map(({ id }) => id)).then((fresh) => {
        if (!live.current) throw new DOMException('Preview closed', 'AbortError');
        const checked = selectedDocument(source.name, forDocument(fresh), viewer, allowedOptions);
        if (JSON.stringify(checked) !== JSON.stringify(document)) throw new Error('These items changed. Close the preview and review the current selection.');
        return checked;
      });
      if (format === 'text') {
        const formatted = confirmed.then(selectedDocumentText);
        // Start the clipboard request in the tap handler. Browsers can wait
        // for the authorized content without losing the user's activation.
        try {
          if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
            await navigator.clipboard.write([new ClipboardItem({
              'text/plain': formatted.then((text) => new Blob([text], { type: 'text/plain' })),
            })]);
          } else {
            await navigator.clipboard.writeText(await formatted);
          }
          if (live.current) setCopied(true);
        } catch {
          const text = await formatted;
          if (live.current) setManualCopy(text);
        }
      } else {
        const checked = await confirmed;
        const blob = await selectedDocumentPdf(checked);
        if (live.current) await shareSelectedPdf(new File([blob], selectedPdfName(checked.title), { type: 'application/pdf' }));
      }
    });
  }

  function startReview() {
    const partnerName = action === 'create' ? friendName : chosen?.partnerName;
    if (!partner || !partnerName || (action === 'create' && (!name.trim() || blockedByContentFilter(name)))) return;
    const selection = {
      viewer, source: { kind: source.kind, id: source.id }, ids: items.map(({ id }) => id),
      destination: chosen?.id ?? null, partner, name: action === 'create' ? name.trim() : null,
    };
    void execute(async () => {
      const plan = await reviewSelectedItems(selection);
      if (!live.current) return;
      request.current = null;
      setReviewRequired(false);
      setReview({ plan, selection, stamp, partnerName, destinationChoiceName: chosen?.name });
    });
  }

  function submitCopy() {
    if (!review || needsReview || !destinationAvailable || (action === 'create' && missingItems > 0)) return;
    void execute(async () => {
      request.current ??= crypto.randomUUID();
      // Never read changing query props here. After a dropped response we
      // resubmit the exact reviewed plan and let the server find its receipt.
      const result = await copySelectedItems({ ...review.selection, version: review.plan.version, requestId: request.current });
      void client.invalidateQueries({ queryKey: ['shared_lists_preview'] });
      void client.invalidateQueries({ queryKey: ['shared_list_items', result.listId] });
      if (live.current) setReceipt(result);
    });
  }

  function backToSelection() {
    request.current = null;
    setReview(null);
    setReviewRequired(false);
    setError('');
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) dismiss(); }}>
      <DialogContent className="max-h-[86dvh] w-[calc(100%-24px)] overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-6" onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{review && destinationAvailable
            ? `${review.selection.ids.length} selected from ${review.plan.sourceName}`
            : `${items.length} selected from ${source.name}`}</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {receipt ? <>
          <p role="status" className="text-sm">{receipt.added} added · {receipt.alreadyPresent} already present · {receipt.unavailable} unavailable</p>
          <Button onClick={() => navigate(sharedListPath(receipt.listId))}>Open shared list</Button>
          <Button variant="outline" onClick={dismiss}>Done</Button>
        </> : action === 'share' ? <>
          {hasOwned && <fieldset className="grid gap-1 rounded-xl border px-3 py-1">
            <legend className="px-1 text-sm font-medium">Include your own details</legend>
            {([
              ['notes', 'Personal notes', source.showNotes],
              ['ratings', 'Personal ratings', source.showRating],
              ['addresses', 'Addresses you entered', source.showLocation],
            ] as const).map(([key, label, available]) => available && <label key={key} className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={options[key]} disabled={busy}
                onChange={(event) => { setCopied(false); setManualCopy(null); setOptions({ ...options, [key]: event.target.checked }); }} />{label}
            </label>)}
          </fieldset>}
          <section aria-label="Document preview" className="max-h-64 overflow-y-auto overscroll-contain rounded-xl border bg-muted/30 p-3">
            <h3 className="break-words font-semibold">{document.title}</h3><p className="type-meta">{document.count}</p>
            <ol className="ml-5 mt-2 list-decimal space-y-1 text-sm">
              {document.lines.map((item) => <li key={item.id} className="break-words">{item.name}
                {item.details.map((detail, index) => <div key={index} className="whitespace-pre-wrap text-muted-foreground">{detail}</div>)}
              </li>)}
            </ol>
          </section>
          {copied && <p role="status" className="type-meta">Formatted text copied</p>}
          {manualCopy && <label className="space-y-1 text-sm">
            Select and copy this formatted text
            <textarea readOnly value={manualCopy} rows={5} onFocus={(event) => event.target.select()}
              className="w-full rounded-lg border bg-background p-2" />
          </label>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button disabled={busy} onClick={() => exportItems('pdf')}><FileDown className="mr-2 h-4 w-4" />{usesNativePdfShare() ? 'Share as PDF' : 'Download PDF'}</Button>
            <Button variant="outline" disabled={busy} onClick={() => exportItems('text')}><Copy className="mr-2 h-4 w-4" />Copy as formatted text</Button>
          </div>
        </> : review && !destinationAvailable ? <>
          <p role="status" className="type-meta">{checkingDestination ? 'Checking destination access…' : 'This shared list is no longer available.'}</p>
          <Button variant="outline" disabled={busy || checkingDestination} onClick={backToSelection}>Choose another list</Button>
        </> : review ? <>
          <p className="text-sm"><strong>{review.plan.destinationName}</strong> · with {review.partnerName}</p>
          <p className="type-meta">{review.selection.ids.length} items · {presetForIcon(review.plan.icon)?.label ?? 'Same list type'}. Existing completion status is preserved without recording a new visit.</p>
          {!!missingItems && <p className="text-sm">{missingItems} selected items are unavailable. {action === 'create' ? 'Update your selection before creating this list.' : 'Only the available items can be added.'}</p>}
          {!!missingStatuses && <p className="text-sm">{missingStatuses} items have no compatible status and will be skipped unless they are already present.</p>}
          <ol className="max-h-52 list-decimal overflow-y-auto overscroll-contain rounded-xl border py-2 pl-8 pr-3 text-sm">
            {review.plan.items.map((item) => <li key={item.id} className="break-words py-0.5">
              {item.name}
              <p className="type-meta">
                {item.target_label && item.target_label !== item.label ? `${item.label} → ${item.target_label}` : item.label}
                {item.meaning === 'other' ? ' · Neither wishlist nor completed' : ''}
                {action === 'add' && !item.target_label ? ' · No compatible status' : ''}
              </p>
              {item.category_map.map((category) => <p key={category.name} className="type-meta">
                {category.targetName ? (category.targetName === category.name ? category.name : `${category.name} → ${category.targetName}`) : `${category.name} · No matching category`}
              </p>)}
            </li>)}
          </ol>
          {needsReview ? <>
            {!error && <p role="alert" className="text-sm">The selection or list settings changed. Review the items again.</p>}
            <Button variant="outline" disabled={busy} onClick={backToSelection}>Review updated selection</Button>
          </> : <div className="flex justify-end gap-2">
            {!request.current && <Button variant="ghost" disabled={busy} onClick={backToSelection}>Back</Button>}
            <Button disabled={busy || (action === 'create' && missingItems > 0)} onClick={submitCopy}>
              {busy ? 'Saving…' : request.current ? 'Retry copy' : action === 'create' ? 'Confirm and create' : 'Confirm and add'}
            </Button>
          </div>}
        </> : <>
          {action === 'create' ? <>
            <label className="space-y-1 text-sm">New list name
              <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder="NYC Food Trip" />
            </label>
            <label className="space-y-1 text-sm">Collaborator
              <select className="h-11 w-full rounded-lg border bg-background px-2" value={friendId} onChange={(event) => setFriend(event.target.value)}>
                <option value="">Choose a friend</option>
                {(friends.data ?? []).map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name || person.username}</option>)}
              </select>
            </label>
            {friends.isError ? <Button variant="outline" onClick={() => void friends.refetch()}>Retry loading friends</Button> :
              friends.isSuccess && !friends.data?.length && <p className="type-meta">Follow a friend before starting a list together.</p>}
          </> : <>
            <label className="space-y-1 text-sm">Compatible shared list
              <select className="h-11 w-full rounded-lg border bg-background px-2" value={destinationId} onChange={(event) => setDestination(event.target.value)}>
                <option value="">Choose a shared list</option>
                {(destinations.data ?? []).map((list) => <option key={list.id} value={list.id}>{list.name} · with {list.partnerName}</option>)}
              </select>
            </label>
            {destinations.isLoading && <p role="status" className="type-meta">Checking shared lists…</p>}
            {destinations.isError ? <Button variant="outline" onClick={() => void destinations.refetch()}>Retry loading lists</Button> :
              destinations.data?.length === 0 && <p className="type-meta">No compatible shared lists are available.</p>}
          </>}
          <Button disabled={busy || !partner || (action === 'create' && !name.trim())} onClick={startReview}>
            {busy ? 'Checking selection…' : `Review ${items.length} ${items.length === 1 ? 'item' : 'items'}`}
          </Button>
        </>}
      </DialogContent>
    </Dialog>
  );
}
