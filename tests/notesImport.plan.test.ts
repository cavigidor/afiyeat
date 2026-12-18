// CP12: status mapping (all 14 presets, customised statuses), duplicates, and running the import with
// bounded concurrency, accurate results, retry of failed rows only, lost answers and account switches.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomList } from '@/components/lists/CreateListDialog';

const h = vi.hoisted(() => ({
  saveCustom: vi.fn(),
  saveRestaurant: vi.fn(),
  create: vi.fn(),
  statuses: {} as Record<string, { id: string; name: string }[]>,
  lists: {} as Record<string, unknown>,
  rows: [] as Record<string, unknown>[],
  /** CP15: what the destination holds (read in pages before writing), by table. */
  existing: { custom_list_items: [] as Record<string, unknown>[], restaurants: [] as Record<string, unknown>[] },
  /** Server response limit (0 = none). */
  limit: 0,
  readFails: false,
  ranges: [] as [number, number][],
}));
vi.mock('@/lib/listItemSave', () => ({ saveCustomListItem: h.saveCustom, saveRestaurant: h.saveRestaurant }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: h.create }));
vi.mock('@/lib/addDestinations', async (orig) => ({
  ...(await orig<typeof import('@/lib/addDestinations')>()),
  fetchListStatuses: async (id: string) => h.statuses[id] ?? [],
}));
vi.mock('@/integrations/supabase/client', () => {
  // A small chainable stand-in for the few reads the import makes.
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    const rowsOf = () => ((h.existing as Record<string, Record<string, unknown>[]>)[table] ?? [])
      .filter((r) => filters.every(([c, v]) => c === 'user_id' || c === 'list_id' || r[c] === v))
      .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = (c: string, v: unknown) => { filters.push([c, v]); return q; };
    q.order = () => q;
    q.single = async () => {
      const id = filters.find(([c]) => c === 'id')?.[1] as string;
      return { data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') };
    };
    q.ilike = async () => ({ data: h.rows, error: null });
    q.limit = async () => (h.readFails ? { data: null, error: { message: 'offline' } } : { data: rowsOf().slice(0, 1), error: null });
    q.range = async (a: number, b: number) => {
      h.ranges.push([a, b]);
      if (h.readFails) return { data: null, error: { message: 'Load failed' } };
      const end = h.limit ? Math.min(b + 1, a + h.limit) : b + 1;
      return { data: rowsOf().slice(a, end), error: null };
    };
    return q;
  };
  return { supabase: { from } };
});

import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { presetByKey } from '@/lib/quickSave';
import { parseNotes } from '@/lib/notesImport/parse';
import {
  markDuplicates, presetStatusOptions, reviewRows, runImport, suggestMapping, summarize,
  type ImportJob, type ImportRunState,
} from '@/lib/notesImport/importPlan';

const ALL = [...V2_PRESETS, ...MORE_PRESETS];
const list = (id: string, icon = '🎬'): CustomList => ({
  id, name: 'Movies', icon, color: '#000', show_location: false, show_price: false, price_mode: 'dollar', show_rating: true, rating_mode: 'stars_5',
  show_notes: true, show_photos: false, status_todo_label: '', status_done_label: '',
});
const job = (n: number, statusId = 'want', over: Partial<ImportJob> = {}): ImportJob => ({ key: `k${n}`, name: `Item ${n}`, address: null, statusId, outcome: 'pending', rowId: `row-${String(n).padStart(4, '0')}`, ...over });
const state = (jobs: ImportJob[], createdListId: string | null = null): ImportRunState => ({ createdListId, jobs });

beforeEach(() => {
  vi.clearAllMocks();
  h.statuses = {}; h.lists = {}; h.rows = [];
  h.existing = { custom_list_items: [], restaurants: [] }; h.limit = 0; h.readFails = false; h.ranges = [];
  h.saveCustom.mockResolvedValue({ status: 'saved', id: 'x', photos: { uploaded: 0, failed: 0 } });
  h.saveRestaurant.mockResolvedValue({ status: 'saved', id: 'r', photos: { uploaded: 0, failed: 0 } });
});

describe('status mapping', () => {
  it('all 14 presets: items -> the first (wishlist) status; ticked -> the last, suggested only', () => {
    expect(ALL).toHaveLength(14);
    for (const p of ALL) {
      const opts = presetStatusOptions(p);
      const m = suggestMapping(opts, p);
      expect(opts.find((o) => o.id === m.wishId)?.name, p.key).toBe(p.statuses[0]);
      if (p.statuses.length > 1) expect(opts.find((o) => o.id === m.doneSuggestionId)?.name, p.key).toBe(p.statuses[p.statuses.length - 1]);
    }
  });

  it('the examples', () => {
    const m = (key: string) => {
      const p = presetByKey(key)!;
      const o = presetStatusOptions(p);
      const s = suggestMapping(o, p);
      return [o.find((x) => x.id === s.wishId)?.name, o.find((x) => x.id === s.doneSuggestionId)?.name];
    };
    expect(m('restaurants')).toEqual(['Want to Go', 'Been']);
    expect(m('movies')).toEqual(['Want to Watch', 'Watched']);
    expect(m('books')).toEqual(['Want to Read', 'Read']);
    expect(m('things_to_do')).toEqual(['Want to Do', 'Done']);
  });

  it('uses the list\'s ACTUAL statuses: renamed ones, and asks when unclear', () => {
    const movies = presetByKey('movies')!;
    // Renamed: no "Want to Watch" but a wishlist-style "Someday"; "Watched" renamed to "Seen it".
    expect(suggestMapping([{ id: 's', name: 'Someday' }, { id: 'w', name: 'Seen it' }], movies)).toEqual({ wishId: 's', doneSuggestionId: null });
    // Two done-like statuses: no guess.
    expect(suggestMapping([{ id: 'a', name: 'Want to Watch' }, { id: 'b', name: 'Seen' }, { id: 'c', name: 'Finished' }], movies).doneSuggestionId).toBeNull();
    // Only done-like statuses: no safe wishlist status - the person must choose.
    expect(suggestMapping([{ id: 'b', name: 'Watched' }], movies).wishId).toBeNull();
  });
});

describe('duplicates in the preview', () => {
  const parsed = parseNotes('- Aba\n- aba\n- Starbucks - 1 N State St\n- Starbucks - 900 W Randolph St\n- Monteverde\n- Dune');

  it('within the paste: a repeat is skipped by default; another branch (different address) is kept but flagged', () => {
    const rows = reviewRows(parsed.rows, []);
    expect(rows.map((r) => [r.name, r.duplicate, r.selected])).toEqual([
      ['Aba', null, true], ['aba', 'pasted', false],
      ['Starbucks', null, true], ['Starbucks', 'similar', true],
      ['Monteverde', null, true], ['Dune', null, true],
    ]);
  });

  it('against the destination: existing items are skipped by default; same name at another address is not merged', () => {
    const rows = reviewRows(parsed.rows, [{ name: 'MONTEVERDE', address: null }, { name: 'Starbucks', address: '1 N State St' }]);
    const by = (n: string, i = 0) => rows.filter((r) => r.name === n)[i];
    expect([by('Monteverde').duplicate, by('Monteverde').selected]).toEqual(['existing', false]);
    expect([by('Starbucks', 0).duplicate, by('Starbucks', 0).selected]).toEqual(['existing', false]);
    expect([by('Starbucks', 1).duplicate, by('Starbucks', 1).selected]).toEqual(['similar', true]);
  });

  it('re-marking after edits never re-selects what the person deselected, nor deselects what they chose', () => {
    let rows = reviewRows(parsed.rows, []);
    rows = rows.map((r) => (r.name === 'aba' ? { ...r, selected: true, touched: true, name: 'Aba Rooftop' } : r));
    rows = markDuplicates(rows, []);
    expect(rows[1]).toMatchObject({ name: 'Aba Rooftop', duplicate: null, selected: true });
    // A row the person unticked stays unticked even when it stops being a duplicate.
    rows = rows.map((r) => (r.name === 'Dune' ? { ...r, selected: false, touched: true } : r));
    expect(markDuplicates(rows, []).find((r) => r.name === 'Dune')?.selected).toBe(false);
    // Untouched rows follow the destination: an item found there later is skipped by default.
    expect(markDuplicates(rows, [{ name: 'Monteverde', address: null }]).find((r) => r.name === 'Monteverde')).toMatchObject({ duplicate: 'existing', selected: false });
  });
});

describe('save-time duplicate rule with typed addresses (chains)', () => {
  it('same name: duplicate when no address differs; another stated address is another branch', async () => {
    const { isDuplicateCustomListItem } = await vi.importActual<typeof import('@/lib/duplicateRestaurant')>('@/lib/duplicateRestaurant');
    h.rows = [{ id: '1', latitude: null, longitude: null, apple_place_id: null, address: '1 N State St' }];
    expect(await isDuplicateCustomListItem('L', { name: 'Starbucks' })).toBe(true);
    expect(await isDuplicateCustomListItem('L', { name: 'Starbucks', address: '1 n state st' })).toBe(true);
    expect(await isDuplicateCustomListItem('L', { name: 'Starbucks', address: '900 W Randolph St' })).toBe(false);
    h.rows = [{ id: '1', latitude: null, longitude: null, apple_place_id: null, address: null }];
    expect(await isDuplicateCustomListItem('L', { name: 'Starbucks', address: '900 W Randolph St' })).toBe(true);
  });
});

describe('running the import', () => {
  const dest = { kind: 'custom' as const, list: list('L1') };

  it('nothing is written until it runs', () => {
    reviewRows(parseNotes('- a\n- b').rows, []);
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('bounded concurrency and progress', async () => {
    let inFlight = 0; let max = 0;
    h.saveCustom.mockImplementation(async () => { inFlight++; max = Math.max(max, inFlight); await new Promise((r) => setTimeout(r, 2)); inFlight--; return { status: 'saved', id: 'x', photos: { uploaded: 0, failed: 0 } }; });
    const progress: number[] = [];
    const res = await runImport(state(Array.from({ length: 20 }, (_, i) => job(i))), { userId: 'me', dest, newListId: 'n', concurrency: 3, onProgress: (d) => progress.push(d) });
    expect(max).toBeLessThanOrEqual(3);
    expect(progress.at(-1)).toBe(20);
    expect(summarize(res.state.jobs)).toEqual({ imported: 20, duplicates: 0, failed: 0, pending: 0, linkFailed: 0, geoFailed: 0 });
  });

  it('partial failure is reported exactly; retry runs only the failed rows', async () => {
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { name: string }) =>
      b.name === 'Item 2' || b.name === 'Item 4' ? { status: 'error', error: new Error('offline') } : { status: 'saved', id: b.name, photos: { uploaded: 0, failed: 0 } });
    const first = await runImport(state([job(1), job(2), job(3), job(4)]), { userId: 'me', dest, newListId: 'n' });
    expect(summarize(first.state.jobs)).toEqual({ imported: 2, duplicates: 0, failed: 2, pending: 0, linkFailed: 0, geoFailed: 0 });
    h.saveCustom.mockClear();
    h.saveCustom.mockResolvedValue({ status: 'saved', id: 'y', photos: { uploaded: 0, failed: 0 } });
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n' });
    expect(h.saveCustom.mock.calls.map((c) => c[2].name).sort()).toEqual(['Item 2', 'Item 4']);
    expect(summarize(second.state.jobs)).toEqual({ imported: 4, duplicates: 0, failed: 0, pending: 0, linkFailed: 0, geoFailed: 0 });
  });

  it('a lost answer: on retry, finding the row\'s own id confirms it was imported - nothing is written again', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('TypeError: Load failed') });
    const first = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    expect(first.state.jobs[0]).toMatchObject({ outcome: 'failed', uncertain: true });
    h.existing.custom_list_items = [{ id: 'row-0001', name: 'Item 1', address: null }]; // our write did land
    h.saveCustom.mockClear();
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n' });
    expect(second.state.jobs[0]).toMatchObject({ outcome: 'imported', uncertain: false });
    expect(h.saveCustom).not.toHaveBeenCalled();
  });

  it('CP15: after a lost answer, a same-named item with ANOTHER id is "already present", not proof of import', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('TypeError: Load failed') });
    const first = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    h.existing.custom_list_items = [{ id: 'someone-else', name: 'item 1', address: null }];
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n' });
    expect(second.state.jobs[0].outcome).toBe('duplicate');
  });

  it('CP15: our own id refused as already existing (the earlier write landed meanwhile) counts as imported', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: { code: '23505', message: 'duplicate key value violates unique constraint "custom_list_items_pkey"' } });
    const res = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    expect(res.state.jobs[0].outcome).toBe('imported');
  });

  it('CP15: a refusal from the server is a certain failure; a dropped connection is uncertain', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: { code: '42501', message: 'permission denied' } });
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('TypeError: Load failed') });
    const res = await runImport(state([job(1), job(2)]), { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(res.state.jobs.map((j) => [j.outcome, !!j.uncertain])).toEqual([['failed', false], ['failed', true]]);
  });

  it('CP15: an uncertain row that meets a duplicate at save time asks by id before deciding', async () => {
    const jobs = [job(1, 'want', { outcome: 'failed', uncertain: true })];
    h.saveCustom.mockResolvedValueOnce({ status: 'duplicate' });
    // Not there at the pre-check, but there when asked by id (landed in between).
    let calls = 0;
    const realExisting = h.existing;
    Object.defineProperty(h, 'existing', { configurable: true, get: () => (calls++ < 1 ? { custom_list_items: [], restaurants: [] } : { custom_list_items: [{ id: 'row-0001', name: 'Item 1' }], restaurants: [] }), set: () => {} });
    const res = await runImport(state(jobs), { userId: 'me', dest, newListId: 'n' });
    Object.defineProperty(h, 'existing', { configurable: true, writable: true, value: realExisting });
    expect(res.state.jobs[0].outcome).toBe('imported');
  });

  it('CP15: if what\'s already in the list can\'t be read, nothing is written this time', async () => {
    h.readFails = true;
    const res = await runImport(state([job(1), job(2)]), { userId: 'me', dest, newListId: 'n' });
    expect(res.status).toBe('check-failed');
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(summarize(res.state.jobs).pending).toBe(2);
  });

  it('a genuine existing match is reported as already present, and nothing existing is touched', async () => {
    h.existing.custom_list_items = [{ id: 'old', name: 'Item 1', address: null }];
    const res = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    expect(res.state.jobs[0].outcome).toBe('duplicate');
    expect(h.saveCustom).not.toHaveBeenCalled();
    // A save-time match found by the save path (added elsewhere meanwhile) is also "already present".
    h.existing.custom_list_items = [];
    h.saveCustom.mockResolvedValueOnce({ status: 'duplicate' });
    const again = await runImport(state([job(2)]), { userId: 'me', dest, newListId: 'n' });
    expect(again.state.jobs[0].outcome).toBe('duplicate');
  });

  it('CP15: Unicode-normalized names and spacing count as the same item; other addresses are other branches', async () => {
    h.existing.custom_list_items = [
      { id: 'e1', name: 'Ame\u0301lie', address: null }, // decomposed é
      { id: 'e2', name: 'Starbucks', address: '1 N  State St' },
    ];
    const res = await runImport(state([
      job(1, 'want', { name: 'Amélie' }), job(2, 'want', { name: 'starbucks', address: '1 n state st' }), job(3, 'want', { name: 'Starbucks', address: '900 W Randolph St' }),
    ]), { userId: 'me', dest, newListId: 'n' });
    expect(res.state.jobs.map((j) => j.outcome)).toEqual(['duplicate', 'duplicate', 'imported']);
  });

  it('CP15: lists with more than 1,000 items are checked in full, even with a smaller server limit', async () => {
    h.limit = 500;
    h.existing.custom_list_items = Array.from({ length: 2300 }, (_, i) => ({ id: `e${String(i).padStart(5, '0')}`, name: `Old ${i}`, address: null }));
    const res = await runImport(state([job(1, 'want', { name: 'Old 2299' }), job(2)]), { userId: 'me', dest, newListId: 'n' });
    expect(res.state.jobs.map((j) => j.outcome)).toEqual(['duplicate', 'imported']);
    expect(h.ranges.map((r) => r[0])).toEqual([0, 500, 1000, 1500, 2000, 2300]);
  });

  it('CP15: the same thing twice in one import is never saved twice at the same moment', async () => {
    const saved = new Set<string>();
    let overlap = 0; const active = new Set<string>();
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { name: string }) => {
      const k = b.name.toLowerCase();
      if (active.has(k)) overlap++;
      active.add(k);
      await new Promise((r) => setTimeout(r, 3));
      active.delete(k);
      if (saved.has(k)) return { status: 'duplicate' };
      saved.add(k);
      return { status: 'saved', id: k, photos: { uploaded: 0, failed: 0 } };
    });
    const res = await runImport(state([job(1, 'want', { name: 'Dune' }), job(2, 'want', { name: 'dune' }), job(3)]), { userId: 'me', dest, newListId: 'n', concurrency: 3 });
    expect(overlap).toBe(0);
    expect(res.state.jobs.map((j) => j.outcome)).toEqual(['imported', 'duplicate', 'imported']);
  });

  it('a new list is created once, private, and reused on retry', async () => {
    const preset = presetByKey('movies')!;
    h.create.mockImplementation(async (_u: string, _p: unknown, _n: string, o: { id: string }) => {
      h.lists[o.id] = list(o.id);
      h.statuses[o.id] = [{ id: `${o.id}-want`, name: 'Want to Watch' }, { id: `${o.id}-watched`, name: 'Watched' }];
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('offline') });
    const newDest = { kind: 'new' as const, preset, name: 'Movies to watch' };
    const jobs = [job(1, 'preset:Want to Watch'), job(2, 'preset:Watched')];
    const first = await runImport(state(jobs), { userId: 'me', dest: newDest, newListId: 'NEW1' });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][3]).toEqual({ id: 'NEW1', visibility: 'private' });
    expect(first.state.createdListId).toBe('NEW1');
    await runImport(first.state, { userId: 'me', dest: newDest, newListId: 'NEW1' });
    expect(h.create).toHaveBeenCalledTimes(1);
    // Preset status names map to the new list's real ids; "Watched" only because the job says so.
    const used = h.saveCustom.mock.calls.map((c) => [c[2].name, c[3].statusId]);
    expect(used).toContainEqual(['Item 2', 'NEW1-watched']);
    expect(used).toContainEqual(['Item 1', 'NEW1-want']);
  });

  it('if the list can\'t be created, nothing is imported and the same id is retried', async () => {
    h.create.mockResolvedValueOnce({ status: 'error', error: new Error('offline') });
    const preset = presetByKey('books')!;
    const res = await runImport(state([job(1, 'preset:Want to Read')]), { userId: 'me', dest: { kind: 'new', preset, name: 'Books' }, newListId: 'B1' });
    expect(res.status).toBe('list-failed');
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(summarize(res.state.jobs).pending).toBe(1);
  });

  it('CP15: stopped before anything starts: no list is created and nothing is written', async () => {
    const preset = presetByKey('movies')!;
    const res = await runImport(state([job(1, 'preset:Want to Watch')]), { userId: 'me', dest: { kind: 'new', preset, name: 'M' }, newListId: 'N', shouldContinue: () => false });
    expect(res.status).toBe('stopped');
    expect(h.create).not.toHaveBeenCalled();
    expect(h.saveCustom).not.toHaveBeenCalled();
  });

  it('stops before the next row when the account changes (or the sheet closes)', async () => {
    let allowed = 3; // one check before starting, then one per row
    const res = await runImport(state(Array.from({ length: 6 }, (_, i) => job(i))), {
      userId: 'me', dest, newListId: 'n', concurrency: 1, shouldContinue: () => allowed-- > 0,
    });
    expect(res.status).toBe('stopped');
    expect(summarize(res.state.jobs)).toMatchObject({ imported: 2, pending: 4 });
  });

  it('My Restaurants: wishlist is "to_go"; a confirmed "Been There" gets no invented visit date', async () => {
    await runImport(state([job(1, 'to_go'), job(2, 'went_to')]), { userId: 'me', dest: { kind: 'restaurants' }, newListId: 'n', concurrency: 1 });
    expect(h.saveRestaurant.mock.calls.map((c) => c[2])).toEqual([
      { status: 'to_go', folderIds: [], visitedAt: null },
      { status: 'went_to', folderIds: [], visitedAt: null },
    ]);
    // Only name and typed address are sent: no notes, ratings or photos.
    expect(Object.keys(h.saveRestaurant.mock.calls[0][1]).sort()).toEqual(['address', 'id', 'name']);
    expect(h.saveRestaurant.mock.calls[0][1].id).toBe('row-0001'); // CP15: the row's own id
  });
});
