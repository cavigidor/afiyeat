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
}));
vi.mock('@/lib/listItemSave', () => ({ saveCustomListItem: h.saveCustom, saveRestaurant: h.saveRestaurant }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: h.create }));
vi.mock('@/lib/addDestinations', async (orig) => ({
  ...(await orig<typeof import('@/lib/addDestinations')>()),
  fetchListStatuses: async (id: string) => h.statuses[id] ?? [],
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (_c: string, id: string) => ({
          eq: () => ({ single: async () => ({ data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') }) }),
          ilike: async () => ({ data: h.rows, error: null }),
          limit: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));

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
const job = (n: number, statusId = 'want', over: Partial<ImportJob> = {}): ImportJob => ({ key: `k${n}`, name: `Item ${n}`, address: null, statusId, outcome: 'pending', ...over });
const state = (jobs: ImportJob[], createdListId: string | null = null): ImportRunState => ({ createdListId, jobs });

beforeEach(() => {
  vi.clearAllMocks();
  h.statuses = {}; h.lists = {}; h.rows = [];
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
    expect(summarize(res.state.jobs)).toEqual({ imported: 20, duplicates: 0, failed: 0, pending: 0 });
  });

  it('partial failure is reported exactly; retry runs only the failed rows', async () => {
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { name: string }) =>
      b.name === 'Item 2' || b.name === 'Item 4' ? { status: 'error', error: new Error('offline') } : { status: 'saved', id: b.name, photos: { uploaded: 0, failed: 0 } });
    const first = await runImport(state([job(1), job(2), job(3), job(4)]), { userId: 'me', dest, newListId: 'n' });
    expect(summarize(first.state.jobs)).toEqual({ imported: 2, duplicates: 0, failed: 2, pending: 0 });
    h.saveCustom.mockClear();
    h.saveCustom.mockResolvedValue({ status: 'saved', id: 'y', photos: { uploaded: 0, failed: 0 } });
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n' });
    expect(h.saveCustom.mock.calls.map((c) => c[2].name).sort()).toEqual(['Item 2', 'Item 4']);
    expect(summarize(second.state.jobs)).toEqual({ imported: 4, duplicates: 0, failed: 0, pending: 0 });
  });

  it('a lost answer: the retry finds the item already there and counts it as imported (not a duplicate)', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('timeout') });
    const first = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    expect(first.state.jobs[0].outcome).toBe('failed');
    h.saveCustom.mockResolvedValueOnce({ status: 'duplicate' });
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n' });
    expect(second.state.jobs[0].outcome).toBe('imported');
  });

  it('a genuine existing match is reported as skipped, and nothing existing is touched', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'duplicate' });
    const res = await runImport(state([job(1)]), { userId: 'me', dest, newListId: 'n' });
    expect(res.state.jobs[0].outcome).toBe('duplicate');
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

  it('stops before the next row when the account changes (or the sheet closes)', async () => {
    let allowed = 2;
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
    expect(Object.keys(h.saveRestaurant.mock.calls[0][1]).sort()).toEqual(['address', 'name']);
  });
});
