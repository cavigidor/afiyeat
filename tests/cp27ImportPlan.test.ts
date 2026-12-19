// CP27: Google Maps places through the CP12 import - link-aware duplicates, wish status by default, notes only
// when chosen, Apple matches by Place ID only, links kept in the list's own details, partial failure and retry.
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
  ensure: vi.fn(),
  writeLink: vi.fn(),
  values: {} as Record<string, Record<string, unknown>>,
}));
vi.mock('@/lib/geo/applyGeo', async (orig) => ({
  ...(await orig<typeof import('@/lib/geo/applyGeo')>()),
  ensureGoogleMapsField: h.ensure,
  writeEmptyOwnerText: h.writeLink,
  geoTargetFor: async () => null,
}));
vi.mock('@/lib/itemDetails', async (orig) => ({
  ...(await orig<typeof import('@/lib/itemDetails')>()),
  fetchListValues: async () => h.values,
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

import { presetByKey } from '@/lib/quickSave';
import { GOOGLE_LINK_MAX, linkIdentity, markDuplicates, reviewRows, runImport, summarize, summarizeExtras, type ImportJob, type ReviewRow } from '@/lib/notesImport/importPlan';
import type { ParsedRow } from '@/lib/notesImport/parse';

const list = (id: string): CustomList => ({
  id, name: 'Restaurants', icon: '🍽️', color: '#000', show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10',
  show_notes: true, show_photos: true, status_todo_label: '', status_done_label: '',
});
const gid = (n: number) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const link = (name: string, n?: number) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}${n ? `&query_place_id=${gid(n)}` : ''}`;
const g = (key: string, name: string, l: string | null, extra: Partial<ReviewRow> = {}): ParsedRow & Partial<ReviewRow> =>
  ({ key, line: 1, kind: 'item', name, address: null, checked: null, link: l, sourceList: 'Want to go', sourceNote: null, ...extra });
const job = (n: number, over: Partial<ImportJob> = {}): ImportJob =>
  ({ key: `k${n}`, name: `Place ${n}`, address: null, statusId: 'want', outcome: 'pending', rowId: `row-${String(n).padStart(4, '0')}`, ...over });
const dest = { kind: 'custom' as const, list: list('L1') };

beforeEach(() => {
  vi.clearAllMocks();
  h.statuses = {}; h.lists = {}; h.rows = []; h.values = {};
  h.existing = { custom_list_items: [], restaurants: [] }; h.limit = 0; h.readFails = false; h.ranges = [];
  h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { id: string }) => ({ status: 'saved', id: b.id, photos: { uploaded: 0, failed: 0 } }));
  h.saveRestaurant.mockResolvedValue({ status: 'saved', id: 'r', photos: { uploaded: 0, failed: 0 } });
  h.ensure.mockResolvedValue(true);
  h.writeLink.mockResolvedValue(true);
});

describe('CP27: Google Maps duplicates in the review', () => {
  it('the same link is the same place: across lists, repeats and the destination', () => {
    const rows = reviewRows([
      g('a', 'Aba', link('Aba', 1)),
      g('b', 'Aba', link('Aba', 1), { sourceList: 'Favorites' }), // the same place saved in two Google lists
      g('c', 'Kasama', link('Kasama', 2)),
    ], [{ id: 'x', name: 'Kasama (River North)', address: null, googleLink: link('Kasama', 2) }]);
    expect(rows.map((r) => [r.key, r.duplicate, r.selected])).toEqual([['a', null, true], ['b', 'pasted', false], ['c', 'existing', false]]);
  });

  it('same name, different Google places (two branches): both kept, flagged to tell apart - never merged', () => {
    const rows = reviewRows([g('a', 'Starbucks', link('Starbucks Loop', 3)), g('b', 'Starbucks', link('Starbucks Wicker Park', 4))], []);
    expect(rows.map((r) => [r.duplicate, r.selected])).toEqual([[null, true], ['similar', true]]);
    // In the destination too: another link with the same name is not "already there".
    const again = reviewRows([g('a', 'Starbucks', link('Starbucks Loop', 3))], [{ id: 'x', name: 'Starbucks', address: null, googleLink: link('Starbucks Wicker Park', 4) }]);
    expect(again[0]).toMatchObject({ duplicate: 'similar', selected: true });
  });

  it('no link on one side: the usual name and address rule applies (a repeat import of a hand-added place)', () => {
    const rows = reviewRows([g('a', 'Monteverde', null)], [{ id: 'x', name: 'monteverde', address: null }]);
    expect(rows[0]).toMatchObject({ duplicate: 'existing', selected: false });
  });

  it('link identity ignores parameter order and the fragment, but not the place', () => {
    expect(linkIdentity('https://www.google.com/maps/search/?query=Aba&api=1#x')).toBe(linkIdentity('https://google.com/maps/search/?api=1&query=Aba'));
    expect(linkIdentity(link('Aba', 1))).not.toBe(linkIdentity(link('Aba', 2)));
    expect(linkIdentity('not a link')).toBeNull();
  });

  it('a choice the person made is kept when duplicates are marked again', () => {
    let rows = reviewRows([g('a', 'Aba', link('Aba', 1)), g('b', 'Aba', link('Aba', 1))], []);
    rows = rows.map((r) => (r.key === 'b' ? { ...r, selected: true, touched: true } : r));
    expect(markDuplicates(rows, []).find((r) => r.key === 'b')?.selected).toBe(true);
  });
});

describe('CP27: importing Google places', () => {
  it('saved places are places to try: the wish status, no visit date, no notes unless chosen', async () => {
    await runImport({ createdListId: null, jobs: [job(1), job(2, { notes: 'Rooftop' })] }, { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(h.saveCustom.mock.calls.map((c) => c[3])).toEqual([
      { statusId: 'want', typeIds: [] },
      { statusId: 'want', typeIds: [], notes: 'Rooftop' },
    ]);
    // My Restaurants: "to_go", never a visit.
    await runImport({ createdListId: null, jobs: [job(3, { statusId: 'to_go' })] }, { userId: 'me', dest: { kind: 'restaurants' }, newListId: 'n' });
    expect(h.saveRestaurant.mock.calls[0][2]).toEqual({ status: 'to_go', folderIds: [], visitedAt: null });
  });

  it('a place matched by hand on Apple Maps is saved by its Apple Place ID only (no address copied)', async () => {
    await runImport({ createdListId: null, jobs: [job(1, { address: 'typed', picked: { applePlaceId: 'I63802885C8189B2B', appleAddress: 'Apple’s address' } })] },
      { userId: 'me', dest, newListId: 'n' });
    expect(h.saveCustom.mock.calls[0][2]).toMatchObject({ address: null, picked: { applePlaceId: 'I63802885C8189B2B' } });
  });

  it('links are kept in the list\'s "Google Maps" detail, once each, only for imported rows', async () => {
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { id: string; name: string }) =>
      b.name === 'Place 2' ? { status: 'duplicate' } : { status: 'saved', id: b.id, photos: { uploaded: 0, failed: 0 } });
    const res = await runImport({ createdListId: null, jobs: [job(1, { googleLink: link('A', 1) }), job(2, { googleLink: link('B', 2) }), job(3)] },
      { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(h.ensure).toHaveBeenCalledTimes(1);
    expect(h.writeLink.mock.calls.map((c) => [c[1].itemId, c[1].key, c[2]])).toEqual([['row-0001', 'c_google_maps', link('A', 1)]]);
    expect(summarize(res.state.jobs)).toMatchObject({ imported: 2, duplicates: 1 });
    expect(summarizeExtras(res.state.jobs).linkFailed).toBe(0);
  });

  it('when the detail can\'t be added, places still import and the missing links are reported', async () => {
    h.ensure.mockResolvedValue(false);
    const res = await runImport({ createdListId: null, jobs: [job(1, { googleLink: link('A', 1) })] }, { userId: 'me', dest, newListId: 'n' });
    expect(h.writeLink).not.toHaveBeenCalled();
    expect(summarize(res.state.jobs)).toMatchObject({ imported: 1 });
    expect(summarizeExtras(res.state.jobs)).toMatchObject({ linkFailed: 1, linkProblems: { 'field-unavailable': [expect.objectContaining({ name: 'Place 1' })] } });
  });

  it('no links wanted: list settings are never touched', async () => {
    await runImport({ createdListId: null, jobs: [job(1)] }, { userId: 'me', dest, newListId: 'n' });
    expect(h.ensure).not.toHaveBeenCalled();
  });

  it('partial failure, then retry: only the failed rows run again; the same link is never written twice', async () => {
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { id: string; name: string }) =>
      b.name === 'Place 2' ? { status: 'error', error: new Error('offline') } : { status: 'saved', id: b.id, photos: { uploaded: 0, failed: 0 } });
    const first = await runImport({ createdListId: null, jobs: [job(1, { googleLink: link('A', 1) }), job(2, { googleLink: link('B', 2) })] },
      { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(summarize(first.state.jobs)).toMatchObject({ imported: 1, failed: 1 });
    // Row 1 is now in the list with its link; the retry finds it and runs only row 2.
    h.existing.custom_list_items = [{ id: 'row-0001', name: 'Place 1', address: null, list_id: 'L1' }];
    h.values = { 'row-0001': { c_google_maps: link('A', 1) } };
    h.saveCustom.mockClear(); h.writeLink.mockClear();
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { id: string }) => ({ status: 'saved', id: b.id, photos: { uploaded: 0, failed: 0 } }));
    const second = await runImport(first.state, { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(h.saveCustom.mock.calls.map((c) => c[2].name)).toEqual(['Place 2']);
    expect(h.writeLink.mock.calls.map((c) => c[1].itemId)).toEqual(['row-0002']);
    expect(summarize(second.state.jobs)).toMatchObject({ imported: 2, failed: 0 });
  });

  it('a repeat import of the same Google place is recognised by its link, even under another name', async () => {
    h.existing.custom_list_items = [{ id: 'old', name: 'Aba Rooftop', address: null, list_id: 'L1' }];
    h.values = { old: { c_google_maps: link('Aba', 1) } };
    const res = await runImport({ createdListId: null, jobs: [job(1, { name: 'Aba', googleLink: link('Aba', 1) })] }, { userId: 'me', dest, newListId: 'n' });
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(summarize(res.state.jobs)).toMatchObject({ duplicates: 1, imported: 0 });
  });

  it('a new list made for the import: created once, private, then the links detail is added to it', async () => {
    h.create.mockResolvedValue({ status: 'created', id: 'NEW', categoriesMissing: false, fields: 'saved', categoryNames: [] });
    h.lists.NEW = list('NEW');
    h.statuses.NEW = [{ id: 'NEW-want', name: 'Want to Go' }, { id: 'NEW-been', name: 'Been' }];
    const preset = presetByKey('restaurants')!;
    await runImport({ createdListId: null, jobs: [job(1, { statusId: 'preset:Want to Go', googleLink: link('A', 1) })] },
      { userId: 'me', dest: { kind: 'new', preset, name: 'Want to go' }, newListId: 'NEW' });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][3]).toEqual({ id: 'NEW', visibility: 'private' });
    expect(h.ensure).toHaveBeenCalledWith('me', 'NEW');
    expect(h.saveCustom.mock.calls[0][3].statusId).toBe('NEW-want');
  });

  it('CP27 correction: a link longer than a detail holds is reported, not written, and the place still imports', async () => {
    const long = `https://www.google.com/maps/search/?api=1&query=${'x'.repeat(GOOGLE_LINK_MAX)}`;
    const res = await runImport({ createdListId: null, jobs: [job(1, { googleLink: long }), job(2, { googleLink: link('B', 2) })] }, { userId: 'me', dest, newListId: 'n', concurrency: 1 });
    expect(h.writeLink.mock.calls.map((c) => c[2])).toEqual([link('B', 2)]);
    const extras = summarizeExtras(res.state.jobs);
    expect(summarize(res.state.jobs).imported).toBe(2);
    expect(extras.linkFailed).toBe(1);
    expect(extras.linkProblems['too-long'].map((j) => j.name)).toEqual(['Place 1']);
  });

  it('CP27 correction: only too-long links: list settings are not touched for nothing', async () => {
    const long = `https://www.google.com/maps/search/?api=1&query=${'x'.repeat(GOOGLE_LINK_MAX)}`;
    await runImport({ createdListId: null, jobs: [job(1, { googleLink: long })] }, { userId: 'me', dest, newListId: 'n' });
    expect(h.ensure).not.toHaveBeenCalled();
  });

  it('CP27 correction: a save that doesn\'t go through is reported as not saved', async () => {
    h.writeLink.mockResolvedValue(false);
    const res = await runImport({ createdListId: null, jobs: [job(1, { googleLink: link('A', 1) })] }, { userId: 'me', dest, newListId: 'n' });
    expect(summarizeExtras(res.state.jobs).linkProblems['not-saved'].map((j) => j.name)).toEqual(['Place 1']);
    h.writeLink.mockRejectedValue(new Error('offline'));
    const res2 = await runImport({ createdListId: null, jobs: [job(2, { googleLink: link('B', 2) })] }, { userId: 'me', dest, newListId: 'n' });
    expect(summarizeExtras(res2.state.jobs).linkProblems['not-saved']).toHaveLength(1);
  });

  it('CP27 correction: duplicates never touch the existing item - no save, no link written', async () => {
    h.existing.custom_list_items = [{ id: 'old', name: 'Aba', address: null, list_id: 'L1' }];
    h.values = { old: { c_google_maps: link('Aba', 1), c_cuisine: 'Mine' } };
    const res = await runImport({ createdListId: null, jobs: [job(1, { name: 'Aba', googleLink: link('Aba', 1), notes: 'From Google' })] }, { userId: 'me', dest, newListId: 'n' });
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(h.writeLink).not.toHaveBeenCalled();
    expect(summarize(res.state.jobs)).toEqual({ imported: 0, duplicates: 1, failed: 0, pending: 0 });
  });
});
