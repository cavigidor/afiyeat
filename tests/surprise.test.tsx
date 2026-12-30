/**
 * CP14 Surprise Me: eligibility (all 14 presets, legacy lists, My Restaurants; wish vs done, in-progress,
 * renamed and missing statuses), scope (Anything, a type, one list), de-duplication, fair picking without
 * an immediate repeat, single/empty, refresh after changes, account switching, failures, reduced motion,
 * and that it never writes anything.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AchievementData, ItemRow, ListRow, RestaurantRow, StatusRow } from '@/lib/achievements/compute';

const h = vi.hoisted(() => ({ uid: 'me' as string | null, data: {} as Record<string, unknown>, fail: false, fetches: [] as string[], writes: [] as unknown[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.uid ? { id: h.uid } : null, loading: false }) }));
vi.mock('@/lib/achievements/data', () => ({
  fetchAchievementData: async (uid: string) => {
    h.fetches.push(uid);
    if (h.fail) throw new Error('offline');
    return structuredClone(h.data[uid]);
  },
}));
// Nothing here may write: any table access is recorded and checked.
vi.mock('@/integrations/supabase/client', () => ({
  supabase: new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { h.writes.push([k, ...a]); throw new Error('no backend access expected'); } }),
}));

import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import {
  eligibleCopies, isWishStatus, listChoices, MY_RESTAURANTS, pickSurprise, presetChoices, scopeCandidates, surpriseCandidates, type SurpriseCandidate,
} from '@/lib/surprise';
import { achievementsKey } from '@/hooks/useAchievements';
import { SurpriseSheet } from '@/components/surprise/SurpriseSheet';

const PRESETS = [...V2_PRESETS, ...MORE_PRESETS];

// ---------------------------------------------------------------------------- fixtures
let seq = 0;
function list(id: string, icon: string, name: string, statusNames: string[]) {
  return { list: { id, icon, name } as ListRow, statuses: statusNames.map((n, i) => ({ id: `${id}-s${i}`, list_id: id, name: n })) as StatusRow[] };
}
function item(listId: string, name: string, statusIdx: number | null, over: Partial<ItemRow> = {}): ItemRow {
  return { id: `i${++seq}`, list_id: listId, name, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: statusIdx == null ? null : `${listId}-s${statusIdx}`, ...over };
}
function rest(name: string, status: string, over: Partial<RestaurantRow> = {}): RestaurantRow {
  return { id: `r${++seq}`, name, address: null, latitude: null, longitude: null, apple_place_id: null, place_id: null, category: 'Restaurant', status, ...over };
}
function data(parts: ReturnType<typeof list>[], items: ItemRow[], over: Partial<AchievementData> = {}): AchievementData {
  return { restaurants: [], lists: parts.map((p) => p.list), statuses: parts.flatMap((p) => p.statuses), items, values: {}, restaurantValues: {}, ...over };
}
const names = (cs: SurpriseCandidate[]) => cs.map((c) => c.name).sort();

/** One list per preset, each with a wish item and a done item. */
function everyPreset() {
  const parts = PRESETS.map((p) => list(`L-${p.key}`, p.icon, p.label, p.statuses));
  const items = PRESETS.flatMap((p) => [item(`L-${p.key}`, `${p.key} wish`, 0), item(`L-${p.key}`, `${p.key} done`, p.statuses.length - 1)]);
  return data(parts, items);
}

// ---------------------------------------------------------------------------- eligibility
describe('eligibility', () => {
  beforeEach(() => { seq = 0; });

  it('all 14 presets: each one\'s own wishlist status is eligible, its done status never', () => {
    expect(PRESETS).toHaveLength(14);
    const cs = surpriseCandidates(everyPreset());
    expect(names(cs)).toEqual(PRESETS.map((p) => `${p.key} wish`).sort());
    // Every type with something to pick is offered, with its own icon and label, in the app's order.
    expect(presetChoices(eligibleCopies(everyPreset())).map((c) => [c.icon, c.label])).toEqual(PRESETS.map((p) => [p.icon, p.label]));
  });

  it('Anything leaves out drinks, wines, beers and bars; choosing those types includes them', () => {
    const d = everyPreset();
    const any = names(scopeCandidates(d, { kind: 'any' }));
    expect(any).toHaveLength(10);
    for (const k of ['drinks', 'wines', 'beers', 'bars_nightlife']) {
      expect(any).not.toContain(`${k} wish`);
      expect(names(scopeCandidates(d, { kind: 'preset', preset: k }))).toEqual([`${k} wish`]);
    }
    expect(names(scopeCandidates(d, { kind: 'preset', preset: 'movies' }))).toEqual(['movies wish']);
  });

  it('classic (legacy) lists: "To Do" is a wish, "Done" is not; they count under Anything', () => {
    const legacy = list('old', '🎁', 'Gift ideas', ['To Do', 'Done']);
    const d = data([legacy], [item('old', 'Kettle', 0), item('old', 'Scarf', 1)]);
    expect(names(scopeCandidates(d, { kind: 'any' }))).toEqual(['Kettle']);
    expect(surpriseCandidates(d)[0]).toMatchObject({ listName: 'Gift ideas', status: 'To Do', preset: null, icon: '🎁' });
  });

  it('in-progress, renamed, unknown and missing statuses are not assumed to be wishes', () => {
    const books = list('b', '📚', 'Books', ['Want to Read', 'Reading', 'Read']);
    const shows = list('s', '📺', 'Shows', ['Want to Watch', 'Watching', 'Finished']);
    const custom = list('c', '🎬', 'Films', ['Maybe someday', 'Loved it']);
    const d = data([books, shows, custom], [
      item('b', 'Reading now', 1), item('s', 'Watching now', 1), item('c', 'Maybe', 0), item('c', 'Loved', 1),
      item('b', 'No status', null), item('b', 'Unknown status', null, { status_id: 'gone' }), item('b', 'Next book', 0),
    ]);
    expect(names(surpriseCandidates(d))).toEqual(['Next book']);
    expect(isWishStatus('  want  to  WATCH ')).toBe(true);
    expect(isWishStatus('Want to Watch?')).toBe(false);
  });

  it('My Restaurants: Want to Go places are eligible, Been ones aren\'t; cafés count as Coffee Shops', () => {
    const d = data([], [], { restaurants: [rest('Saffron', 'to_go'), rest('Old haunt', 'went_to'), rest('Bean Bar', 'to_go', { category: 'Cafe' })] });
    const cs = surpriseCandidates(d);
    expect(names(cs)).toEqual(['Bean Bar', 'Saffron']);
    expect(cs.find((c) => c.name === 'Bean Bar')).toMatchObject({ preset: 'coffee_shops', listId: MY_RESTAURANTS, listName: 'My Restaurants', status: 'Want to Go' });
  });

  it('the same thing in several lists is one choice; done anywhere means not offered', () => {
    const a = list('a', '🍽️', 'Date night', ['Want to Go', 'Been']);
    const b = list('b', '🍽️', 'Chicago', ['Want to Go', 'Been']);
    const d = data([a, b], [
      item('a', 'Saffron', 0, { apple_place_id: 'P1' }), item('b', 'Saffron', 0, { apple_place_id: 'P1' }),
      item('a', 'Elske', 0, { apple_place_id: 'P2' }), item('b', 'Elske', 1, { apple_place_id: 'P2' }), // been, in Chicago
    ], { restaurants: [rest('Saffron', 'to_go', { apple_place_id: 'P1' })] });
    expect(names(surpriseCandidates(d))).toEqual(['Saffron']);
    // In one list, its own copy - so View item opens it in that list.
    const inB = scopeCandidates(d, { kind: 'list', listId: 'b' });
    expect(inB).toHaveLength(1);
    expect(inB[0].path).toBe(`/my-lists/b?item=${d.items[1].id}`);
    expect(scopeCandidates(d, { kind: 'list', listId: 'a' }).map((c) => c.name)).toEqual(['Saffron']);
  });

  it('CP15 order: scope first, then one per thing - a copy in a drinks-type list never hides a valid choice', () => {
    const bars = list('bars', '🍹', 'Bars', ['Want to Go', 'Been']);
    const food = list('food', '🍽️', 'Dinner', ['Want to Go', 'Been']);
    const cafes = list('cafes', '☕', 'Cafés', ['Want to Go', 'Been']);
    // The same place in a Bars list (first) and a Restaurants list; another in Restaurants and Coffee Shops.
    const d = data([bars, food, cafes], [
      item('bars', 'Lula', 0, { apple_place_id: 'L' }), item('food', 'Lula', 0, { apple_place_id: 'L' }),
      item('food', 'Kopi', 0, { apple_place_id: 'K' }), item('cafes', 'Kopi', 0, { apple_place_id: 'K' }),
    ]);
    const any = scopeCandidates(d, { kind: 'any' });
    expect(any.map((c) => [c.name, c.listName])).toEqual([['Lula', 'Dinner'], ['Kopi', 'Dinner']]);
    // Each type offers every eligible thing in it, counted within that type.
    const copies = eligibleCopies(d);
    expect(presetChoices(copies).map((c) => [c.label, c.count])).toEqual([['Restaurants', 2], ['Coffee Shops', 1], ['Bars & Nightlife', 1]]);
    expect(names(scopeCandidates(d, { kind: 'preset', preset: 'coffee_shops' }))).toEqual(['Kopi']);
    expect(scopeCandidates(d, { kind: 'preset', preset: 'bars_nightlife' })[0].listName).toBe('Bars');
  });

  it('CP15 order: done anywhere still wins over every scope', () => {
    const bars = list('bars', '🍹', 'Bars', ['Want to Go', 'Been']);
    const food = list('food', '🍽️', 'Dinner', ['Want to Go', 'Been']);
    const d = data([bars, food], [item('bars', 'Lula', 1, { apple_place_id: 'L' }), item('food', 'Lula', 0, { apple_place_id: 'L' })]);
    expect(scopeCandidates(d, { kind: 'any' })).toEqual([]);
    expect(scopeCandidates(d, { kind: 'list', listId: 'food' })).toEqual([]);
  });

  it('one list: only that list; My Restaurants is a list too; only lists with something to pick are offered', () => {
    const a = list('a', '🎬', 'Movies', ['Want to Watch', 'Watched']);
    const z = list('z', '📚', 'Books', ['Want to Read', 'Reading', 'Read']);
    const d = data([a, z], [item('a', 'Dune', 0), item('a', 'Heat', 1), item('z', 'Read one', 2)], { restaurants: [rest('Saffron', 'to_go')] });
    expect(names(scopeCandidates(d, { kind: 'list', listId: 'a' }))).toEqual(['Dune']);
    expect(names(scopeCandidates(d, { kind: 'list', listId: MY_RESTAURANTS }))).toEqual(['Saffron']);
    expect(listChoices(d).map((c) => [c.label, c.count])).toEqual([['My Restaurants', 1], ['Movies', 1]]);
  });

  it('shows only details the person entered - never an address (often Apple-derived) away from its map', () => {
    const m = list('m', '🎬', 'Movies', ['Want to Watch', 'Watched']);
    const t = list('t', '🎟️', 'Things', ['Want to Do', 'Done']);
    const d = data([m, t], [item('m', 'Arrival', 0, { id: 'x1' }), item('t', 'Riverwalk', 0, { address: '1 River St' })], { values: { x1: { c_year: 2016, c_director: 'Denis Villeneuve' } } });
    const cs = surpriseCandidates(d);
    expect(cs.find((c) => c.name === 'Arrival')!.info).toContain('2016');
    expect(cs.find((c) => c.name === 'Riverwalk')!.info).toBe('');
    expect(JSON.stringify(cs)).not.toContain('1 River St');
  });

  it('editorial (Afiyeat Picks), shared two-person lists and other people\'s items are simply not in the records it reads', async () => {
    // fetchAchievementData reads only the owner's custom_lists/custom_list_items/restaurants (user_id = me),
    // never shared_lists, and drops official collections - covered in tests/achievementsData.test.ts.
    const src = (await import('node:fs')).readFileSync('src/lib/achievements/data.ts', 'utf8');
    expect(src).not.toMatch(/shared_list/);
    expect(src).toMatch(/myOfficialListIds/);
    // An item whose list isn't among the person's lists (e.g. an editorial list removed by the read) is never offered.
    const d = data([list('mine', '🎬', 'Movies', ['Want to Watch', 'Watched'])], [item('mine', 'Mine', 0), item('pick', 'Editorial', 0)]);
    expect(names(surpriseCandidates(d))).toEqual(['Mine']);
  });
});

// ---------------------------------------------------------------------------- picking
describe('picking', () => {
  const cs = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, name: `n${i}` }) as SurpriseCandidate);

  it('fair: every choice can come up, each about equally often', () => {
    const pool = cs(4);
    const seen = new Map<string, number>();
    for (let i = 0; i < 4000; i++) { const p = pickSurprise(pool, null)!; seen.set(p.key, (seen.get(p.key) ?? 0) + 1); }
    expect(seen.size).toBe(4);
    for (const n of seen.values()) expect(n).toBeGreaterThan(800);
    // Deterministic with a given rng: the range [0,1) maps onto the choices evenly.
    expect([0, 0.25, 0.5, 0.99].map((r) => pickSurprise(pool, null, () => r)!.key)).toEqual(['k0', 'k1', 'k2', 'k3']);
  });

  it('never the same thing twice in a row when there is anything else', () => {
    const pool = cs(2);
    let prev: string | null = null;
    for (let i = 0; i < 200; i++) { const p = pickSurprise(pool, prev)!; expect(p.key).not.toBe(prev); prev = p.key; }
  });

  it('one choice: that one; none: nothing', () => {
    expect(pickSurprise(cs(1), 'k0')!.key).toBe('k0');
    expect(pickSurprise([], null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------- the sheet
let client: QueryClient;
function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }
const open = (props: Partial<React.ComponentProps<typeof SurpriseSheet>> = {}) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/my-lists']}>
        <Routes><Route path="*" element={<><Where /><SurpriseSheet open onOpenChange={() => {}} {...props} /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
let reduced = true;
const surpriseButton = () => screen.getByRole('button', { name: /^Surprise me$/ });

function hubData() {
  const movies = list('m', '🎬', 'Movies', ['Want to Watch', 'Watched']);
  const wines = list('w', '🍷', 'Wines', ['Want to Try', 'Tried']);
  return data([movies, wines], [item('m', 'Dune', 0), item('m', 'Arrival', 0), item('m', 'Heat', 1), item('w', 'Barolo', 0)]);
}

describe('Surprise Me sheet', () => {
  beforeEach(() => {
    seq = 0;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.uid = 'me'; h.fail = false; h.fetches = []; h.writes = [];
    h.data = { me: hubData(), other: data([list('o', '📚', 'Books', ['Want to Read', 'Reading', 'Read'])], [item('o', 'Other person\'s book', 0)]) };
    reduced = true;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('choose, tap, view or try again; Anything leaves out wines', async () => {
    open();
    expect(screen.getByTestId('surprise-loading')).toBeTruthy();
    await screen.findByText('What are you in the mood for?');
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['✨Anything', '🎬Movies', '🍷Wines']);
    expect(screen.getByText('From 2 things you want to do')).toBeTruthy();
    fireEvent.click(surpriseButton());
    const first = screen.getByTestId('surprise-result').textContent!;
    expect(first).toMatch(/^🎬(Dune|Arrival)In Movies · Want to Watch$/);
    fireEvent.click(screen.getByRole('button', { name: /Surprise me again/ }));
    const second = screen.getByTestId('surprise-result').textContent!;
    expect(second).not.toBe(first); // two choices: never the same twice in a row
    fireEvent.click(screen.getByRole('button', { name: 'View item' }));
    expect(screen.getByTestId('where').textContent).toMatch(/^\/my-lists\/m\?item=i\d$/);
    expect(h.writes).toEqual([]); // nothing created, nothing marked done
  });

  it('choosing a type clears the previous pick; drinks-type lists can be chosen explicitly', async () => {
    open();
    await screen.findByText('What are you in the mood for?');
    fireEvent.click(surpriseButton());
    expect(screen.getByTestId('surprise-result')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Wines/ }));
    expect(screen.queryByTestId('surprise-result')).toBeNull();
    fireEvent.click(surpriseButton());
    expect(screen.getByTestId('surprise-result').textContent).toContain('Barolo');
    expect(screen.getByTestId('surprise-only')).toBeTruthy(); // the only wine
    expect((screen.getByRole('button', { name: /Surprise me again/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('from inside a list: only that list, no scope choice', async () => {
    open({ listId: 'm', listName: 'Movies' });
    await screen.findByText('Surprise me from Movies');
    await waitFor(() => expect(screen.getByText('From 2 things you want to do')).toBeTruthy());
    expect(screen.queryByText('What are you in the mood for?')).toBeNull();
    fireEvent.click(surpriseButton());
    expect(screen.getByTestId('surprise-result').textContent).toMatch(/Dune|Arrival/);
  });

  it('nothing to pick: a friendly empty state with Explore and My lists', async () => {
    h.data = { me: data([list('m', '🎬', 'Movies', ['Want to Watch', 'Watched'])], [item('m', 'Seen it', 1)]) };
    open();
    expect(await screen.findByTestId('surprise-empty')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    expect(screen.getByTestId('where').textContent).toBe('/explore');
  });

  it('a failed read is an error with Try again, never "nothing to pick"', async () => {
    h.fail = true;
    open();
    expect(await screen.findByTestId('surprise-error')).toBeTruthy();
    expect(screen.queryByTestId('surprise-empty')).toBeNull();
    h.fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('What are you in the mood for?')).toBeTruthy();
  });

  it('reads the records again on opening, so nothing deleted or completed elsewhere can be picked', async () => {
    await client.prefetchQuery({ queryKey: achievementsKey('me'), queryFn: () => hubData() }); // a stale copy in cache
    const d = hubData();
    d.items = d.items.filter((i) => i.name !== 'Dune'); // deleted meanwhile
    h.data = { me: d };
    open();
    await screen.findByText('What are you in the mood for?');
    expect(h.fetches).toEqual(['me']);
    expect(screen.getByText('From 1 thing you want to do')).toBeTruthy();
  });

  it('a pick that\'s completed or deleted while shown disappears (after the usual refresh)', async () => {
    open({ listId: 'm', listName: 'Movies' });
    await waitFor(() => expect(screen.getByText('From 2 things you want to do')).toBeTruthy());
    fireEvent.click(surpriseButton());
    const picked = screen.getByTestId('surprise-result').textContent!.includes('Dune') ? 'Dune' : 'Arrival';
    const d = hubData();
    d.items = d.items.map((i) => (i.name === picked ? { ...i, status_id: 'm-s1' } : i)); // marked Watched
    h.data = { me: d };
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    await waitFor(() => expect(screen.queryByTestId('surprise-result')).toBeNull());
    expect(screen.getByText('From 1 thing you want to do')).toBeTruthy();
  });

  it('another account: the previous pick goes, and only their own things are offered', async () => {
    const view = open();
    await screen.findByText('What are you in the mood for?');
    fireEvent.click(surpriseButton());
    expect(screen.getByTestId('surprise-result')).toBeTruthy();
    h.uid = 'other';
    view.rerender(
      <QueryClientProvider client={client}><MemoryRouter><SurpriseSheet open onOpenChange={() => {}} /></MemoryRouter></QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('From 1 thing you want to do')).toBeTruthy());
    expect(screen.queryByTestId('surprise-result')).toBeNull();
    fireEvent.click(surpriseButton());
    expect(screen.getByTestId('surprise-result').textContent).toContain('Other person\'s book');
    expect(screen.queryByText(/Dune|Arrival/)).toBeNull();
    expect(achievementsKey('me')).not.toEqual(achievementsKey('other'));
  });

  it('signed out: nothing is read or shown', async () => {
    h.uid = null;
    open();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.fetches).toEqual([]);
    expect(screen.queryByTestId('surprise-result')).toBeNull();
  });

  it('with motion allowed, a short shuffle, then the pick; reduced motion shows it at once', async () => {
    reduced = false;
    open();
    await screen.findByText('What are you in the mood for?');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fireEvent.click(surpriseButton());
    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByTestId('surprise-rolling')).toBeTruthy();
    expect(screen.queryByTestId('surprise-result')).toBeNull();
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByTestId('surprise-rolling')).toBeNull();
    expect(screen.getByTestId('surprise-result')).toBeTruthy();
    vi.useRealTimers();
    // Reduced motion: no shuffle at all.
    reduced = true;
    fireEvent.click(screen.getByRole('button', { name: /Surprise me again/ }));
    expect(screen.queryByTestId('surprise-rolling')).toBeNull();
    expect(screen.getByTestId('surprise-result')).toBeTruthy();
  });

  it('CP15: a failed re-read is never used, even with older records cached', async () => {
    await client.prefetchQuery({ queryKey: achievementsKey('me'), queryFn: () => hubData() });
    h.fail = true;
    open();
    expect(await screen.findByTestId('surprise-error')).toBeTruthy();
    expect(screen.queryByText('What are you in the mood for?')).toBeNull();
  });

  it('CP15: switching to an account with cached records re-reads them before offering anything', async () => {
    await client.prefetchQuery({ queryKey: achievementsKey('other'), queryFn: () => h.data.other as AchievementData }); // cached earlier
    const view = open();
    await screen.findByText('What are you in the mood for?');
    const d = structuredClone(h.data.other) as AchievementData;
    d.items = []; // their book was deleted on another device since
    h.data.other = d;
    h.fetches = [];
    h.uid = 'other';
    view.rerender(<QueryClientProvider client={client}><MemoryRouter><SurpriseSheet open onOpenChange={() => {}} /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByTestId('surprise-empty')).toBeTruthy();
    expect(h.fetches).toContain('other');
  });

  it('CP15: changing the scope or the account mid-shuffle cancels it; nothing appears afterwards', async () => {
    reduced = false;
    const view = open();
    await screen.findByText('What are you in the mood for?');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fireEvent.click(surpriseButton());
    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByTestId('surprise-rolling')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Wines/ }));
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.queryByTestId('surprise-rolling')).toBeNull();
    expect(screen.queryByTestId('surprise-result')).toBeNull();
    // Again, then the account changes mid-shuffle.
    fireEvent.click(screen.getByRole('radio', { name: /Anything/ }));
    fireEvent.click(surpriseButton());
    act(() => { vi.advanceTimersByTime(100); });
    h.uid = 'other';
    view.rerender(<QueryClientProvider client={client}><MemoryRouter><SurpriseSheet open onOpenChange={() => {}} /></MemoryRouter></QueryClientProvider>);
    act(() => { vi.advanceTimersByTime(2000); });
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByText('From 1 thing you want to do')).toBeTruthy());
    expect(screen.queryByTestId('surprise-result')).toBeNull();
    expect(screen.queryByText(/Dune|Arrival/)).toBeNull();
  });
});
