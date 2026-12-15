/**
 * CP22B My World on the real My Passport page, with the person's own records:
 * - one request feeds the totals, the globe and the badges, and they agree;
 * - ordinary edits (complete, back to saved, change the country, delete, delete one duplicate, add) reach
 *   the globe through the existing refresh, without remounting it or moving the camera;
 * - failures are never zeros, and confirmed countries stay during a failed background refresh;
 * - item links open the contributing record;
 * - another account's late response never appears.
 * The globe renderer is replaced by a probe here (no WebGL in jsdom); its own behaviour is covered by
 * tests/globeCanvas.test.tsx and the real-browser checks (scripts/globe/acceptance.mjs).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { forwardRef, useEffect, useImperativeHandle } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AchievementData, ItemRow } from '@/lib/achievements/compute';

const h = vi.hoisted(() => ({
  uid: 'me' as string | null,
  data: {} as Record<string, AchievementData | Promise<AchievementData>>,
  fail: false,
  fetches: [] as string[],
  g: { mounts: 0, unmounts: 0, props: [] as Array<Record<string, unknown>>, flyTo: vi.fn(), reset: vi.fn(), onSelect: null as null | ((c: unknown) => void) },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.uid ? { id: h.uid } : null, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/achievements/data', () => ({
  fetchAchievementData: async (uid: string) => {
    h.fetches.push(uid);
    if (h.fail) throw new Error('offline');
    return h.data[uid];
  },
}));
vi.mock('@/components/globe/GlobeCanvas', () => {
  const Probe = forwardRef<unknown, Record<string, unknown>>(function Probe(props, ref) {
    useImperativeHandle(ref, () => ({ flyTo: h.g.flyTo, reset: h.g.reset, goTo: vi.fn(), zoomBy: vi.fn(), stats: () => null, view: () => null, loseContext: () => false }));
    useEffect(() => { h.g.mounts += 1; (props.onStatus as (s: string) => void)('ready'); return () => { h.g.unmounts += 1; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
    h.g.props.push(props);
    h.g.onSelect = props.onSelect as (c: unknown) => void;
    return <div data-testid="globe-probe" />;
  });
  return { default: Probe, GlobeCanvas: Probe };
});

import { achievementsKey } from '@/hooks/useAchievements';
import { computeAchievements } from '@/lib/achievements/compute';
import { computePassport } from '@/lib/achievements/passport';
import MyPassport from '@/pages/MyPassport';

const last = () => h.g.props[h.g.props.length - 1];
const highlights = () => [...(last()?.highlights as string[])].sort();

// ---- records ------------------------------------------------------------------------------------------
const LISTS = [{ id: 'travel', icon: '🌍' }, { id: 'travel2', icon: '🌍' }, { id: 'food', icon: '🍽️' }, { id: 'beans', icon: '🫘' }];
const STATUSES = [
  { id: 'travel-0', list_id: 'travel', name: 'Planned' }, { id: 'travel-1', list_id: 'travel', name: 'Visited' },
  { id: 'travel2-0', list_id: 'travel2', name: 'Planned' }, { id: 'travel2-1', list_id: 'travel2', name: 'Visited' },
  { id: 'food-0', list_id: 'food', name: 'Want to Go' }, { id: 'food-1', list_id: 'food', name: 'Been' },
  { id: 'beans-0', list_id: 'beans', name: 'Want to Try' }, { id: 'beans-1', list_id: 'beans', name: 'Tried' },
];
const FIELD: Record<string, string> = { travel: 'c_country', travel2: 'c_country', food: 'c_cuisine', beans: 'c_origin' };
type Row = { id: string; list: string; name: string; done: boolean; value?: string; address?: string };
function records(rows: Row[], extra: Partial<AchievementData> = {}): AchievementData {
  const items: ItemRow[] = rows.map((r) => ({ id: r.id, list_id: r.list, name: r.name, address: r.address ?? null, latitude: null, longitude: null, apple_place_id: null, status_id: `${r.list}-${r.done ? 1 : 0}` }));
  const values: Record<string, Record<string, string>> = {};
  for (const r of rows) if (r.value) values[r.id] = { [FIELD[r.list]]: r.value };
  return { restaurants: [], lists: LISTS, statuses: STATUSES, items, values, restaurantValues: {}, ...extra };
}
let rows: Row[];
const base = (): Row[] => [
  { id: 'kyoto', list: 'travel', name: 'Kyoto', done: true, value: 'Japan' },
  { id: 'rome', list: 'travel', name: 'Rome', done: true, value: 'Italy' },
  { id: 'rome-copy', list: 'travel2', name: 'Rome', done: true, value: 'Italy' }, // the same place, saved twice
  { id: 'reykjavik', list: 'travel', name: 'Reykjavík', done: false, value: 'Iceland' },
  { id: 'trattoria', list: 'food', name: 'Trattoria', done: true, value: 'Italian', address: 'Chicago, IL' },
  { id: 'guji', list: 'beans', name: 'Guji', done: true, value: 'Ethiopia', address: 'Roasted in Portland' },
];

let client: QueryClient;
const renderPassport = () => render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/my-passport']}>
      <Routes><Route path="/my-passport" element={<MyPassport />} /><Route path="*" element={<p data-testid="elsewhere" />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
/** What the person changed, then the app's ordinary refresh (AchievementWatcher invalidates this query). */
async function change(next: Row[]) {
  rows = next;
  h.data.me = records(rows);
  await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
}
const tab = (id: string) => { const t = screen.getByTestId(`world-tab-${id}`); fireEvent.mouseDown(t); fireEvent.click(t); };

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.uid = 'me';
  h.fail = false;
  h.fetches = [];
  rows = base();
  h.data = { me: records(rows) };
  Object.assign(h.g, { mounts: 0, unmounts: 0, props: [], onSelect: null });
  h.g.flyTo.mockReset();
  h.g.reset.mockReset();
});

describe('My World on My Passport', () => {
  it('one request; the globe, the totals and the badges agree', async () => {
    renderPassport();
    await screen.findByTestId('globe-probe');
    expect(h.fetches).toEqual(['me']);
    const passport = computePassport(records(rows));
    const badges = computeAchievements(records(rows)).badges;
    expect(highlights()).toEqual(['ITA', 'JPN']);
    expect(passport.countriesVisited.countries).toEqual(['Italy', 'Japan']);
    expect(badges.find((b) => b.badge.metric === 'countriesVisited')!.found).toEqual(['Italy', 'Japan']);
    expect(screen.getAllByTestId('passport-stat')[3].textContent).toBe('2Countries visited');
    expect(screen.getByTestId('world-count').textContent).toBe('2');
    tab('cuisines');
    expect(highlights()).toEqual(['ITA']); // an Italian restaurant in Chicago: Italy's cuisine, not a visit
    tab('coffee');
    expect(highlights()).toEqual(['ETH']); // grown in Ethiopia, roasted in Portland
    expect(h.fetches).toEqual(['me']);
  });

  it('live updates: complete, back to saved, change the country, delete, delete one duplicate, add - one globe, camera untouched', async () => {
    renderPassport();
    await screen.findByTestId('globe-probe');
    act(() => h.g.onSelect!({ a3: 'ISL' }));
    const sheet = () => screen.getByTestId('country-sheet');
    expect(within(sheet()).getByTestId('country-saved').textContent).toBe('1 destination saved for later');

    // Marking Reykjavík visited: Iceland lights up, its details follow.
    await change(rows.map((r) => (r.id === 'reykjavik' ? { ...r, done: true } : r)));
    await waitFor(() => expect(highlights()).toEqual(['ISL', 'ITA', 'JPN']));
    expect(within(sheet()).getByTestId('country-done').textContent).toBe('1 visited destination');
    expect(screen.getAllByTestId('passport-stat')[3].textContent).toBe('3Countries visited');

    // Back to Planned: not highlighted, but still listed as saved.
    await change(rows.map((r) => (r.id === 'reykjavik' ? { ...r, done: false } : r)));
    await waitFor(() => expect(highlights()).toEqual(['ITA', 'JPN']));
    expect(within(sheet()).getByTestId('country-saved').textContent).toBe('1 destination saved for later');

    // Kyoto's country edited to South Korea.
    await change(rows.map((r) => (r.id === 'kyoto' ? { ...r, value: 'South Korea' } : r)));
    await waitFor(() => expect(highlights()).toEqual(['ITA', 'KOR']));

    // One of Rome's two copies deleted: Italy stays (the other copy is visited), and it's one place either way.
    await change(rows.filter((r) => r.id !== 'rome-copy'));
    await waitFor(() => expect(h.fetches.length).toBe(5));
    expect(highlights()).toEqual(['ITA', 'KOR']);

    // Rome deleted: Italy goes.
    await change(rows.filter((r) => r.id !== 'rome'));
    await waitFor(() => expect(highlights()).toEqual(['KOR']));

    // A new visited place.
    await change([...rows, { id: 'lima', list: 'travel', name: 'Lima', done: true, value: 'Peru' }]);
    await waitFor(() => expect(highlights()).toEqual(['KOR', 'PER']));

    expect([h.g.mounts, h.g.unmounts]).toEqual([1, 0]); // never rebuilt
    expect(h.g.reset).not.toHaveBeenCalled(); // never moved
    expect(h.g.flyTo).not.toHaveBeenCalled();
    expect(last().selected).toBe('ISL'); // the open country stays selected
  });

  it('conflicting duplicates are decided once, exactly as My Passport decides them', async () => {
    rows = [
      { id: 'a', list: 'food', name: 'Osteria', done: true, value: 'Italian', address: 'Main St' },
      { id: 'b', list: 'food', name: 'Osteria', done: true, value: 'French', address: 'Main St' },
    ];
    h.data.me = records(rows);
    renderPassport();
    await screen.findByTestId('globe-probe');
    tab('cuisines');
    const p = computePassport(records(rows));
    expect(p.cuisines.countries).toEqual(['Italy']);
    expect(highlights()).toEqual(['ITA']);
    expect(screen.getByTestId('world-count').textContent).toBe('1');
  });

  it('item links open the contributing record (a list item, or a My Restaurants place)', async () => {
    h.data.me = records(base(), {
      restaurants: [{ id: 'r1', name: 'Sushi Kaz', address: 'Chicago', latitude: null, longitude: null, apple_place_id: 'apl-1', place_id: null, category: 'Restaurant', status: 'went_to' }],
      restaurantValues: { r1: { c_cuisine: 'Japanese' } },
    });
    renderPassport();
    await screen.findByTestId('globe-probe');
    act(() => h.g.onSelect!({ a3: 'JPN' }));
    let links = within(screen.getByTestId('country-sheet')).getAllByTestId('world-entry');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/my-lists/travel?item=kyoto']);
    tab('cuisines');
    links = within(screen.getByTestId('country-sheet')).getAllByTestId('world-entry');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/my-list?item=r1']);
    fireEvent.click(links[0]);
    expect(await screen.findByTestId('elsewhere')).toBeTruthy();
  });

  it('a failed first read is an error with Try again - never zeros, never an empty globe', async () => {
    h.fail = true;
    renderPassport();
    expect(await screen.findByTestId('passport-error')).toBeTruthy();
    expect(screen.queryByTestId('my-world')).toBeNull();
  });

  it('a failed background refresh keeps the confirmed countries', async () => {
    renderPassport();
    await screen.findByTestId('globe-probe');
    h.fail = true;
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    await waitFor(() => expect(screen.getByText(/Try again|Retry/i)).toBeTruthy());
    expect(highlights()).toEqual(['ITA', 'JPN']);
    expect(screen.getByTestId('world-count').textContent).toBe('2');
  });

  it('switching accounts: the previous account’s late response never appears', async () => {
    let releaseA!: (d: AchievementData) => void;
    h.data = {
      me: new Promise<AchievementData>((r) => { releaseA = r; }),
      other: records([{ id: 'x', list: 'travel', name: 'Lima', done: true, value: 'Peru' }]),
    };
    const view = renderPassport();
    expect(await screen.findByTestId('passport-loading')).toBeTruthy();
    h.uid = 'other';
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/my-passport']}><Routes><Route path="/my-passport" element={<MyPassport />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByTestId('globe-probe');
    expect(highlights()).toEqual(['PER']);
    expect(last().account).toBe('other');
    await act(async () => { releaseA(records(base())); await Promise.resolve(); });
    expect(highlights()).toEqual(['PER']);
    expect(screen.getByTestId('world-count').textContent).toBe('1');
  });

  it('switching accounts clears the previous account’s selection and details and starts a fresh globe', async () => {
    h.data = { me: records(base()), other: records([{ id: 'x', list: 'travel', name: 'Lima', done: true, value: 'Peru' }]) };
    const view = renderPassport();
    await screen.findByTestId('globe-probe');
    act(() => h.g.onSelect!({ a3: 'JPN' }));
    expect(screen.getByTestId('country-sheet')).toBeTruthy();
    h.uid = 'other';
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/my-passport']}><Routes><Route path="/my-passport" element={<MyPassport />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(highlights()).toEqual(['PER']));
    expect(screen.queryByTestId('country-sheet')).toBeNull();
    expect(last().selected).toBeNull();
    expect([h.g.mounts, h.g.unmounts]).toEqual([2, 1]);
    expect(last().account).toBe('other');
  });

  it('signed out: no My World at all', () => {
    h.uid = null;
    renderPassport();
    expect(screen.queryByTestId('my-world')).toBeNull();
    expect(h.fetches).toEqual([]);
  });
});
