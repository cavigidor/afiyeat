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
import { isDoneStatus } from '@/lib/statusMeaning';
import { readAllPages } from '@/lib/pagedRead';
import { sameAddress } from '@/lib/duplicateRestaurant';
import { applyGeo, ensureGoogleMapsField, geoTargetFor, GOOGLE_MAPS_FIELD, writeEmptyOwnerText } from '@/lib/geo/applyGeo';
import type { PickedPlace } from '@/lib/appleMaps';
import { fetchListValues, type ItemValues } from '@/lib/itemDetails';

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
    const clear = statuses.filter((s) => isDoneStatus(s.name));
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
  /** CP27 (Google Maps import): the place's own Google Maps link, its source list and the person's note. */
  link?: string | null;
  sourceList?: string;
  sourceNote?: string | null;
  /** CP27: the Apple Maps place the person picked for this row (only its Place ID is ever stored). */
  picked?: (PickedPlace & { name: string }) | null;
}

/** CP27: a text detail holds at most 2,000 characters (lists_v2_owner_fields); longer links aren't kept. */
export const GOOGLE_LINK_MAX = 2000;
export type LinkProblem = 'too-long' | 'field-unavailable' | 'not-saved';

export interface ExistingItem {
  id?: string;
  name: string;
  address: string | null;
  /** CP27: the item's own Google Maps link (its "Google Maps" detail), when it has one. */
  googleLink?: string | null;
}

/** CP27: one spelling per Google Maps link, so the same saved place is recognised across lists and imports. */
export function linkIdentity(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    u.hash = '';
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}?${[...u.searchParams].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&')}`;
  } catch {
    return null;
  }
}

// Same rule as the save-time check (duplicateRestaurant.sameAddress): case and repeated spaces ignored.
const sameAddr = (a: string | null, b: string | null) => !a?.trim() || !b?.trim() || sameAddress(a, b);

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
  const seen: { name: string; address: string | null; link: string | null }[] = [];
  const existingLinks = new Set(existing.map((e) => linkIdentity(e.googleLink)).filter(Boolean));
  return rows.map((r) => {
    if (r.kind === 'heading') return { ...r, duplicate: null };
    const name = normalizeName(r.name);
    if (!name) return { ...r, duplicate: null };
    const link = linkIdentity(r.link);
    // CP27: two different Google Maps links are two places, even with one name (two branches of a chain).
    const otherPlace = (other: string | null | undefined) => !!link && !!other && other !== link;
    const inDest = existing.filter((e) => normalizeName(e.name) === name);
    const inPaste = seen.filter((e) => e.name === name);
    let duplicate: DuplicateKind = null;
    const wanted = r.touched ? r.selected : r.kind === 'item';
    if (link && existingLinks.has(link)) duplicate = 'existing';
    else if (wanted && link && seen.some((e) => e.link === link)) duplicate = 'pasted';
    else if (inDest.some((e) => !otherPlace(linkIdentity(e.googleLink)) && sameAddr(e.address, r.address))) duplicate = 'existing';
    else if (wanted && inPaste.some((e) => !otherPlace(e.link) && sameAddr(e.address, r.address))) duplicate = 'pasted';
    else if (inDest.length || inPaste.length) duplicate = 'similar';
    const selected = r.touched ? r.selected : wanted && duplicate !== 'existing' && duplicate !== 'pasted';
    if (selected) seen.push({ name, address: r.address, link });
    return { ...r, duplicate, selected };
  });
}

/**
 * What's in the destination already (ids, names and typed addresses), read only. CP15: every row, in
 * deterministic pages (lists past 1,000 items, or a backend with a smaller response limit, are read whole).
 */
export async function fetchExistingItems(dest: ImportDestination, userId: string, listId?: string | null, opts?: { withLinks?: boolean }): Promise<ExistingItem[]> {
  const id = dest.kind === 'custom' ? dest.list.id : listId ?? null;
  if (dest.kind === 'new' && !id) return [];
  const items = await readAllPages<ExistingItem>(() => (dest.kind === 'restaurants'
    ? supabase.from('restaurants').select('id, name, address').eq('user_id', userId).order('id')
    : supabase.from('custom_list_items').select('id, name, address').eq('list_id', id!).order('id')));
  if (dest.kind === 'restaurants' || !opts?.withLinks) return items;
  // CP27: each item's own Google Maps link (its "Google Maps" detail), so the same saved place is
  // recognised again. Unreadable details just mean "no links known": names and addresses still apply.
  const values = await fetchListValues(id!).catch(() => ({} as Record<string, ItemValues>));
  return items.map((e) => {
    const link = e.id ? values[e.id]?.[GOOGLE_MAPS_FIELD.key] : undefined;
    return typeof link === 'string' && link ? { ...e, googleLink: link } : e;
  });
}

export async function fetchDestinationStatuses(dest: ImportDestination): Promise<StatusOption[]> {
  if (dest.kind === 'restaurants') return RESTAURANT_STATUSES;
  if (dest.kind === 'new') return presetStatusOptions(dest.preset);
  return (await fetchListStatuses(dest.list.id)).map((s) => ({ id: s.id, name: s.name }));
}

// ---------------------------------------------------------------------------
// Running the import
// ---------------------------------------------------------------------------
/**
 * CP15 outcomes, each certain:
 *  - pending:   not attempted (yet)
 *  - imported:  confirmed - this row was written (its own id is in the list)
 *  - duplicate: already present - the same thing is in the list, and it isn't a row this import wrote
 *  - failed:    not saved (or not known to be saved: `uncertain`; a retry finds out by the row's id)
 */
export type RowOutcome = 'pending' | 'imported' | 'duplicate' | 'failed';

export interface ImportJob {
  key: string;
  name: string;
  address: string | null;
  /** The status this row goes into: a status id (or preset:<name> for a new list), never inferred. */
  statusId: string;
  outcome: RowOutcome;
  /** CP15: the id this row is written with - fixed for the import, so a retry can recognise its own write. */
  rowId: string;
  /** A failure whose write may still have landed (no answer from the server). Resolved by rowId on retry. */
  uncertain?: boolean;
  /** CP26: a place the person accepted in the review (Cuisine, Origin, Region or Country), written after the row. */
  geo?: string;
  /** CP26: the row was imported but its accepted place couldn't be added. */
  geoFailed?: boolean;
  /** CP27: the person's own note, only when they chose to bring notes along. */
  notes?: string;
  /** CP27: the place's own Google Maps link, kept in the list's "Google Maps" detail. */
  googleLink?: string;
  /** CP27: the row was imported but its Google Maps link couldn't be kept. */
  linkFailed?: boolean;
  /**
   * CP27: why - too long for a detail (over GOOGLE_LINK_MAX characters), the list's "Google Maps" detail
   * isn't available (hidden by the person, 30 details already, or details not on this backend), or the save
   * itself didn't go through (the item's details changed meanwhile, are full, or the connection failed).
   */
  linkProblem?: LinkProblem;
  /** CP27: the Apple Maps place the person picked (only its Place ID is stored, by the usual save rules). */
  picked?: PickedPlace | null;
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
  /** CP15: what's already in the list couldn't be read, so nothing was written in this attempt. */
  | { status: 'check-failed'; state: ImportRunState }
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

/** The server answered (a Postgres/PostgREST error code): the write certainly didn't happen. */
const answered = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.length > 0;
};
/** Our own row id already exists: an earlier attempt's write landed. */
const ownRowExists = (error: unknown) => {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === '23505' && /_pkey/.test(e.message ?? '');
};
const jobKey = (j: ImportJob) => `${normalizeName(j.name)}|${(j.address ?? '').trim().replace(/\s+/g, ' ').toLowerCase()}`;

/**
 * Import every job still pending or failed; jobs already imported or skipped are never touched again.
 * Bounded concurrency, progress callbacks, and a certain per-row outcome (CP15):
 *  - Stopping (closed sheet, sign-out, another account, or Stop) is checked before the destination list is
 *    created and before each row. Writes already on their way may still complete; they're reported. A stop
 *    never undoes anything already imported.
 *  - Just before writing, the destination is read again (every page): a row whose own id is there is
 *    confirmed imported; a row whose thing is there already (same normalized name, compatible address -
 *    the review's rule) is "already present". If that read fails, nothing is written this time.
 *  - The same thing twice in one import is saved one after the other, never at the same moment.
 * Never deletes anything.
 */
export async function runImport(state: ImportRunState, opts: RunOptions): Promise<RunResult> {
  const { userId, dest, concurrency = 3 } = opts;
  const keepGoing = () => (opts.shouldContinue ? opts.shouldContinue() : true);
  if (!keepGoing()) return { status: 'stopped', state };

  let custom: Awaited<ReturnType<typeof resolveCustomDestination>> = null;
  if (dest.kind !== 'restaurants') {
    try {
      custom = await resolveCustomDestination(userId, dest, state, opts.newListId);
    } catch {
      return { status: 'list-failed', state };
    }
  }

  // Reconcile against what's really there now.
  let existing: ExistingItem[];
  try {
    existing = await fetchExistingItems(dest, userId, custom?.list.id ?? null, { withLinks: state.jobs.some((j) => j.googleLink) });
  } catch {
    return { status: 'check-failed', state };
  }
  const ids = new Set(existing.map((e) => e.id).filter(Boolean));
  for (const job of state.jobs) {
    if (job.outcome !== 'pending' && job.outcome !== 'failed') continue;
    if (ids.has(job.rowId)) { job.outcome = 'imported'; job.uncertain = false; continue; }
    const name = normalizeName(job.name);
    const link = linkIdentity(job.googleLink);
    // CP27: the same Google Maps link is the same place; a different link is a different place.
    const same = (e: ExistingItem) => {
      const theirs = linkIdentity(e.googleLink);
      if (link && theirs) return link === theirs;
      return normalizeName(e.name) === name && sameAddr(e.address, job.address);
    };
    if (existing.some(same)) { job.outcome = 'duplicate'; job.uncertain = false; }
  }

  const todo = state.jobs.filter((j) => j.outcome === 'pending' || j.outcome === 'failed');
  const total = todo.length;
  let done = 0;

  // CP27: Google Maps links are kept in the list's own "Google Maps" detail (added once, if allowed).
  const linksWanted = dest.kind !== 'restaurants' && todo.some((j) => j.googleLink && j.googleLink.length <= GOOGLE_LINK_MAX);
  const linksReady = linksWanted ? await ensureGoogleMapsField(userId, custom!.list.id).catch(() => false) : false;

  const saveOne = async (job: ImportJob): Promise<SaveResult> => {
    const basics = job.picked?.applePlaceId
      ? { name: job.name, address: null, id: job.rowId, picked: job.picked }
      : { name: job.name, address: job.address, id: job.rowId };
    const notes = job.notes?.trim() ? job.notes.trim() : null;
    if (dest.kind === 'restaurants') {
      const status = job.statusId === 'went_to' ? 'went_to' : 'to_go';
      // A confirmed "Been There" from a note has no real visit date: none is invented.
      return saveRestaurant(userId, basics, { status, folderIds: [], visitedAt: null, ...(notes ? { notes } : {}) });
    }
    const statusId = custom!.statusIdFor(job.statusId);
    if (!statusId) return { status: 'error', error: Object.assign(new Error('status-missing'), { code: 'status-missing' }) };
    return saveCustomListItem(userId, custom!.list, basics, { statusId, typeIds: [], ...(notes ? { notes } : {}) });
  };
  const rowIsOurs = async (job: ImportJob): Promise<boolean | null> => {
    const table = dest.kind === 'restaurants' ? 'restaurants' : 'custom_list_items';
    const { data, error } = await supabase.from(table).select('id').eq('id', job.rowId).limit(1);
    return error ? null : (data?.length ?? 0) > 0;
  };

  // One thing at a time per name+address, so two copies in one paste can't both pass the check at once.
  const lanes = new Map<string, Promise<void>>();
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (next < todo.length) {
      if (!keepGoing()) { stopped = true; return; }
      const job = todo[next++];
      const key = jobKey(job);
      const before = lanes.get(key) ?? Promise.resolve();
      let release!: () => void;
      lanes.set(key, new Promise<void>((r) => { release = r; }));
      await before;
      try {
        let result: SaveResult;
        try {
          result = await saveOne(job);
        } catch (error) {
          result = { status: 'error', error };
        }
        if (result.status === 'saved') {
          job.outcome = 'imported';
          job.uncertain = false;
          if (job.geo) {
            // Accepted in the review; only into the empty field of the row just written. Never fails the row.
            const target = dest.kind === 'restaurants'
              ? await geoTargetFor({ kind: 'restaurants' }, job.rowId, 'restaurants')
              : await geoTargetFor({ kind: 'custom', listId: custom!.list.id, listIcon: custom!.list.icon }, job.rowId);
            job.geoFailed = !(target && (await applyGeo(userId, target, job.geo).catch(() => false)));
          }
          if (job.googleLink && dest.kind !== 'restaurants') {
            // Only ever into an empty detail of the item just added: never over anything already there.
            job.linkProblem = job.googleLink.length > GOOGLE_LINK_MAX ? 'too-long'
              : !linksReady ? 'field-unavailable'
              : (await writeEmptyOwnerText(userId, { kind: 'item', listId: custom!.list.id, itemId: job.rowId, key: GOOGLE_MAPS_FIELD.key }, job.googleLink).catch(() => false)) ? undefined
              : 'not-saved';
            job.linkFailed = !!job.linkProblem;
          }
        }
        else if (result.status === 'duplicate') {
          // A match might be our own earlier write that landed after the check above: ask by id.
          const ours = job.uncertain ? await rowIsOurs(job) : false;
          if (ours) { job.outcome = 'imported'; job.uncertain = false; }
          else if (ours === null) job.outcome = 'failed'; // can't tell yet; stays uncertain for a retry
          else job.outcome = 'duplicate';
        } else if (ownRowExists(result.error)) { job.outcome = 'imported'; job.uncertain = false; }
        else {
          job.outcome = 'failed';
          // No answer from the server (a dropped connection): the write may still have landed.
          job.uncertain = !answered(result.error) || !!job.uncertain;
        }
        done++;
        opts.onProgress?.(done, total);
      } finally {
        release();
      }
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

/** CP27 (Google Maps import): imported rows whose Google Maps link or accepted place couldn't be added, and why. */
export function summarizeExtras(jobs: ImportJob[]) {
  const imported = jobs.filter((j) => j.outcome === 'imported');
  const problem = (p: LinkProblem) => imported.filter((j) => j.linkProblem === p);
  return {
    linkFailed: imported.filter((j) => j.linkFailed).length,
    linkProblems: { 'too-long': problem('too-long'), 'field-unavailable': problem('field-unavailable'), 'not-saved': problem('not-saved') } as Record<LinkProblem, ImportJob[]>,
    geoFailed: imported.filter((j) => j.geoFailed).length,
  };
}
