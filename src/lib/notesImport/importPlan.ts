// CP12: what to import, where, with which status - and running it with bounded concurrency, accurate
// results and a safe retry. Nothing here writes until runImport is called after the person confirms.
//
// Reuses the existing pieces: createListFromPreset (idempotent by id, private), saveCustomListItem /
// saveRestaurant (their own duplicate checks), fetchListStatuses, defaultStatusId (never a done status).
import { supabase } from '@/integrations/supabase/client';
import type { CustomList } from '@/components/lists/CreateListDialog';
import { fetchListStatuses } from '@/lib/addDestinations';
import { createListFromPreset } from '@/lib/listCreate';
import { saveCustomListItem, saveRestaurant, type SaveResult } from '@/lib/listItemSave';
import type { ListPresetDef } from '@/lib/listPresets';
import { defaultStatusId } from '@/lib/quickSave';
import { normalizeName, type ParsedRow } from './parse';

// ---------------------------------------------------------------------------
// Destinations
// ---------------------------------------------------------------------------
export type ImportDestination =
  | { kind: 'restaurants' }
  | { kind: 'custom'; list: CustomList }
  | { kind: 'new'; preset: ListPresetDef; name: string };

export interface StatusOption { id: string; name: string }

/** The two My Restaurants statuses, as options (its statuses are fixed, not rows). */
export const RESTAURANT_STATUSES: StatusOption[] = [{ id: 'to_go', name: 'Want to Go' }, { id: 'went_to', name: 'Been There' }];

/** A new list's statuses before it exists: the preset's names stand in for ids until it's created. */
export const presetStatusOptions = (preset: ListPresetDef): StatusOption[] => preset.statuses.map((name) => ({ id: `preset:${name}`, name }));

const DONE = /^(been|been there|visited|watched|read|done|tried|finished|completed|seen|went)$/i;

export interface StatusMapping {
  /** For unchecked items and plain lines. Null: no safe wishlist status - the person must choose. */
  wishId: string | null;
  /** Suggested for checked items. Null: none clearly fits - the person must choose (or import them as wishlist). */
  doneSuggestionId: string | null;
}

/**
 * From the destination's ACTUAL statuses. Wishlist: the same rule Quick Save uses (never a done status).
 * Completed: the preset's last status if the list still has it by that name, else exactly one status that
 * clearly means done; anything less certain is left for the person.
 */
export function suggestMapping(statuses: StatusOption[], preset: ListPresetDef | null): StatusMapping {
  const norm = (s: string) => s.trim().toLowerCase();
  const wishId = defaultStatusId(statuses, preset);
  let doneSuggestionId: string | null = null;
  const last = preset?.statuses[preset.statuses.length - 1];
  const byPreset = last && preset!.statuses.length > 1 ? statuses.filter((s) => norm(s.name) === norm(last)) : [];
  if (byPreset.length === 1) doneSuggestionId = byPreset[0].id;
  else {
    const clear = statuses.filter((s) => DONE.test(s.name.trim()));
    if (clear.length === 1) doneSuggestionId = clear[0].id;
  }
  if (doneSuggestionId === wishId) doneSuggestionId = null;
  return { wishId, doneSuggestionId };
}

// ---------------------------------------------------------------------------
// Review rows and duplicates
// ---------------------------------------------------------------------------
export type DuplicateKind = 'pasted' | 'existing' | 'similar' | null;

export interface ReviewRow extends ParsedRow {
  selected: boolean;
  duplicate: DuplicateKind;
  /** The person ticked or unticked this row themselves: their choice is never changed for them. */
  touched?: boolean;
}

export interface ExistingItem { name: string; address: string | null }

const sameAddr = (a: string | null, b: string | null) => !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Initial review state: items selected, rows we're unsure about deselected, duplicates flagged.
 *  - 'pasted':   the same name (and no conflicting address) earlier in this paste - deselected.
 *  - 'existing': already in the destination by the save-time rule (same name; a different stated
 *                address is another branch) - deselected, i.e. skipped by default.
 *  - 'similar':  same name but a different stated address (another branch) - kept, flagged to review.
 */
export function reviewRows(rows: ParsedRow[], existing: ExistingItem[]): ReviewRow[] {
  return markDuplicates(rows.map((r) => ({ ...r, selected: r.kind === 'item', duplicate: null })), existing);
}

/**
 * Recompute duplicate flags (after edits, or when the destination - and so what's already there -
 * changes). A row the person hasn't touched is deselected while it's a duplicate; a row they ticked or
 * unticked keeps their choice.
 */
export function markDuplicates(rows: ReviewRow[], existing: ExistingItem[]): ReviewRow[] {
  const seen: { name: string; address: string | null }[] = [];
  return rows.map((r) => {
    if (r.kind === 'heading') return { ...r, duplicate: null };
    const name = normalizeName(r.name);
    if (!name) return { ...r, duplicate: null };
    const inDest = existing.filter((e) => normalizeName(e.name) === name);
    const inPaste = seen.filter((e) => e.name === name);
    let duplicate: DuplicateKind = null;
    const wanted = r.touched ? r.selected : r.kind === 'item';
    if (inDest.some((e) => sameAddr(e.address, r.address))) duplicate = 'existing';
    else if (wanted && inPaste.some((e) => sameAddr(e.address, r.address))) duplicate = 'pasted';
    else if (inDest.length || inPaste.length) duplicate = 'similar';
    const selected = r.touched ? r.selected : wanted && duplicate !== 'existing' && duplicate !== 'pasted';
    if (selected) seen.push({ name, address: r.address });
    return { ...r, duplicate, selected };
  });
}

/** What's in the destination already (names and typed addresses), read only. */
export async function fetchExistingItems(dest: ImportDestination, userId: string): Promise<ExistingItem[]> {
  if (dest.kind === 'new') return [];
  const q = dest.kind === 'restaurants'
    ? supabase.from('restaurants').select('name, address').eq('user_id', userId)
    : supabase.from('custom_list_items').select('name, address').eq('list_id', dest.list.id);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as ExistingItem[];
}

export async function fetchDestinationStatuses(dest: ImportDestination): Promise<StatusOption[]> {
  if (dest.kind === 'restaurants') return RESTAURANT_STATUSES;
  if (dest.kind === 'new') return presetStatusOptions(dest.preset);
  return (await fetchListStatuses(dest.list.id)).map((s) => ({ id: s.id, name: s.name }));
}

// ---------------------------------------------------------------------------
// Running the import
// ---------------------------------------------------------------------------
export type RowOutcome = 'pending' | 'imported' | 'duplicate' | 'failed';

export interface ImportJob {
  key: string;
  name: string;
  address: string | null;
  /** The status this row goes into: a status id (or preset:<name> for a new list), never inferred. */
  statusId: string;
  outcome: RowOutcome;
  /** A failure whose write may still have landed: a later "duplicate" for it means our own write. */
  uncertain?: boolean;
}

export interface ImportRunState {
  /** The list made for this import (kept across retries so a retry never makes a second one). */
  createdListId: string | null;
  jobs: ImportJob[];
}

export interface RunOptions {
  userId: string;
  dest: ImportDestination;
  /** Id for a new list, fixed for this import session. */
  newListId: string;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
  /** Checked before each row: false stops (sign-out / account switch / sheet closed). */
  shouldContinue?: () => boolean;
}

export type RunResult =
  | { status: 'done'; state: ImportRunState }
  | { status: 'list-failed'; state: ImportRunState }
  | { status: 'stopped'; state: ImportRunState };

async function resolveCustomDestination(userId: string, dest: ImportDestination, state: ImportRunState, newListId: string) {
  if (dest.kind === 'custom') return { list: dest.list, statusIdFor: (id: string) => id };
  if (dest.kind !== 'new') return null;
  if (!state.createdListId) {
    let created;
    try {
      created = await createListFromPreset(userId, dest.preset, dest.name, { id: newListId, visibility: 'private' });
    } catch (error) {
      created = { status: 'error' as const, error };
    }
    if (created.status === 'error') throw new Error('list-failed');
    state.createdListId = created.id;
  }
  const { data: list, error } = await supabase.from('custom_lists').select('*').eq('id', state.createdListId).eq('user_id', userId).single();
  if (error || !list) throw new Error('list-failed');
  const statuses = await fetchListStatuses(state.createdListId);
  const byName = new Map(statuses.map((s) => [s.name.trim().toLowerCase(), s.id]));
  return {
    list: list as unknown as CustomList,
    statusIdFor: (id: string) => (id.startsWith('preset:') ? byName.get(id.slice(7).trim().toLowerCase()) ?? null : id),
  };
}

/**
 * Import every job still pending or failed; jobs already imported or skipped are never touched again.
 * Bounded concurrency, progress callbacks, and an accurate per-row outcome. Never deletes anything.
 */
export async function runImport(state: ImportRunState, opts: RunOptions): Promise<RunResult> {
  const { userId, dest, concurrency = 3 } = opts;
  const todo = state.jobs.filter((j) => j.outcome === 'pending' || j.outcome === 'failed');
  const total = todo.length;
  let done = 0;
  const keepGoing = () => (opts.shouldContinue ? opts.shouldContinue() : true);

  let custom: Awaited<ReturnType<typeof resolveCustomDestination>> = null;
  if (dest.kind !== 'restaurants') {
    try {
      custom = await resolveCustomDestination(userId, dest, state, opts.newListId);
    } catch {
      return { status: 'list-failed', state };
    }
  }

  const saveOne = async (job: ImportJob): Promise<SaveResult> => {
    const basics = { name: job.name, address: job.address };
    if (dest.kind === 'restaurants') {
      const status = job.statusId === 'went_to' ? 'went_to' : 'to_go';
      // A confirmed "Been There" from a note has no real visit date: none is invented.
      return saveRestaurant(userId, basics, { status, folderIds: [], visitedAt: null });
    }
    const statusId = custom!.statusIdFor(job.statusId);
    if (!statusId) return { status: 'error', error: new Error('status-missing') };
    return saveCustomListItem(userId, custom!.list, basics, { statusId, typeIds: [] });
  };

  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (next < todo.length) {
      if (!keepGoing()) { stopped = true; return; }
      const job = todo[next++];
      let result: SaveResult;
      try {
        result = await saveOne(job);
      } catch (error) {
        result = { status: 'error', error };
      }
      if (result.status === 'saved') job.outcome = 'imported';
      else if (result.status === 'duplicate') {
        // After an uncertain failure, a match can only be our own earlier write landing.
        job.outcome = job.uncertain ? 'imported' : 'duplicate';
      } else {
        job.outcome = 'failed';
        job.uncertain = true;
      }
      done++;
      opts.onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, todo.length || 1)) }, worker));
  return { status: stopped ? 'stopped' : 'done', state };
}

export function summarize(jobs: ImportJob[]) {
  return {
    imported: jobs.filter((j) => j.outcome === 'imported').length,
    duplicates: jobs.filter((j) => j.outcome === 'duplicate').length,
    failed: jobs.filter((j) => j.outcome === 'failed').length,
    pending: jobs.filter((j) => j.outcome === 'pending').length,
  };
}
