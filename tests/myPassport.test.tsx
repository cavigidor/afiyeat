/**
 * CP13 My Passport: headline statistics and their definitions, the per-type breakdown, world sections,
 * consistency with Achievements (same records, same rules, one fetch), editorial lists excluded, states
 * (loading, failed, empty, zero), refresh after changes, and per-account privacy.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AchievementData, ItemRow, RestaurantRow } from '@/lib/achievements/compute';

const h = vi.hoisted(() => ({ uid: 'me' as string | null, data: {} as Record<string, unknown>, fail: false, fetches: [] as string[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.uid ? { id: h.uid } : null, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/achievements/data', () => ({
  fetchAchievementData: async (uid: string) => {
    h.fetches.push(uid);
    if (h.fail) throw new Error('offline');
    return h.data[uid];
  },
}));

import { computeAchievements } from '@/lib/achievements/compute';
import { computePassport } from '@/lib/achievements/passport';
import { achievementsKey, useAchievements } from '@/hooks/useAchievements';
import MyPassport from '@/pages/MyPassport';
import { ProfilePassport } from '@/components/achievements/ProfilePassport';

// ---------------------------------------------------------------------------- fixtures
let seq = 0;
const LISTS = {
  rest: { id: 'rest', icon: '🍽️' }, rest2: { id: 'rest2', icon: '🍽️' }, movies: { id: 'movies', icon: '🎬' }, books: { id: 'books', icon: '📚' },
  travel: { id: 'travel', icon: '🌍' }, things: { id: 'things', icon: '🎟️' }, beans: { id: 'beans', icon: '🫘' }, wines: { id: 'wines', icon: '🍷' },
  legacy: { id: 'legacy', icon: '📋' },
};
const STATUS: Record<string, [string, string]> = {
  rest: ['Want to Go', 'Been'], rest2: ['Want to Go', 'Been'], movies: ['Want to Watch', 'Watched'], books: ['Want to Read', 'Read'],
  travel: ['Planned', 'Visited'], things: ['Want to Do', 'Done'], beans: ['Want to Try', 'Tried'], wines: ['Want to Try', 'Tried'], legacy: ['To Do', 'Done'],
};
const statuses = Object.entries(STATUS).flatMap(([list, [want, done]]) => [
  { id: `${list}-want`, list_id: list, name: want }, { id: `${list}-done`, list_id: list, name: done },
]);
function item(list: keyof typeof LISTS, name: string, done: boolean, over: Partial<ItemRow> = {}): ItemRow {
  return { id: `i${++seq}`, list_id: list, name, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: `${list}-${done ? 'done' : 'want'}`, ...over };
}
function rest(name: string, status: 'to_go' | 'went_to', over: Partial<RestaurantRow> = {}): RestaurantRow {
  return { id: `r${++seq}`, name, address: null, latitude: null, longitude: null, apple_place_id: null, place_id: null, category: 'Restaurant', status, ...over };
}
function data(items: ItemRow[], over: Partial<AchievementData> = {}): AchievementData {
  return { restaurants: [], lists: Object.values(LISTS), statuses, items, values: {}, restaurantValues: {}, ...over };
}

/** A realistic account: duplicates across lists, wishlist items, drinks, details filled and missing. */
function sample(): AchievementData {
  const sushi = item('rest', 'Sushi Ko', true, { apple_place_id: 'A1' });
  const sushiAgain = item('rest2', 'Sushi Ko', true, { apple_place_id: 'A1' }); // same place, second list
  const pasta = item('rest', 'Pasta Bar', true, { apple_place_id: 'A2' });
  const wishRest = item('rest', 'Wishlist Grill', false, { apple_place_id: 'A3' });
  const fusion = item('rest', 'Fusion Box', true, { apple_place_id: 'A4' });
  const tokyo = item('travel', 'Tokyo', true);
  const paris = item('travel', 'Paris', true);
  const rome = item('travel', 'Rome', false); // planned: not visited
  const museumT = item('travel', 'Louvre', true, { apple_place_id: 'M1' });
  const museumD = item('things', 'Louvre', true, { apple_place_id: 'M1' }); // same place in two types
  const dune = item('movies', 'Dune', true);
  const arrival = item('movies', 'Arrival', false);
  const book = item('books', 'Sapiens', true);
  const bean = item('beans', 'Yirgacheffe', true);
  const wine = item('wines', 'Barolo', true); // shown, never in totals
  const legacy = item('legacy', 'Old thing', true);
  return data([sushi, sushiAgain, pasta, wishRest, fusion, tokyo, paris, rome, museumT, museumD, dune, arrival, book, bean, wine, legacy], {
    restaurants: [rest('Sushi Ko', 'went_to', { apple_place_id: 'A1' }), rest('Corner Diner', 'to_go', { apple_place_id: 'A9' })],
    values: {
      [sushi.id]: { c_cuisine: 'Japanese' }, [pasta.id]: { c_cuisine: 'Italian' }, [fusion.id]: { c_cuisine: 'Fusion' },
      [tokyo.id]: { c_country: 'Japan' }, [rome.id]: { c_country: 'Italy' }, [bean.id]: { c_origin: 'Ethiopia' },
      // Paris has no Country yet: missing, not counted.
    },
  });
}

// ---------------------------------------------------------------------------- statistics
describe('statistics', () => {
  beforeEach(() => { seq = 0; });

  it('headline metrics, by their exact definitions', () => {
    const p = computePassport(sample());
    // Saved: distinct things wherever saved (Sushi Ko once across 2 lists + My Restaurants; the Louvre once).
    expect(p.itemsSaved).toBe(15);
    // Completed: distinct done things, not wishlist, not wines: Sushi, Pasta, Fusion, Tokyo, Paris, Louvre, Dune, Sapiens, Yirgacheffe, Old thing.
    expect(p.experiencesCompleted).toBe(10);
    // Types with at least one qualifying completion: restaurants, travel, things_to_do, movies, books, coffee_beans (not wines, not untyped).
    expect(p.listTypesExplored).toBe(6);
    // Countries visited: only from Visited Travel items with a Country. Rome is planned; Paris has none.
    expect(p.countriesVisited).toMatchObject({ available: true, countries: ['Japan'], missing: 2 });
  });

  it('agrees with Achievements: same records, same rules', () => {
    const d = sample();
    const p = computePassport(d);
    const a = computeAchievements(d).badges;
    const count = (id: string) => a.find((b) => b.badge.id === id)!.count;
    expect(p.experiencesCompleted).toBe(count('explorer'));
    expect(p.itemsSaved).toBe(count('collector'));
    expect(p.countriesVisited.countries.length).toBe(count('globetrotter'));
    expect(p.cuisines.countries.length).toBe(count('around_the_world'));
    expect(p.coffeeOrigins.countries.length).toBe(count('bean_explorer'));
    expect(p.breakdown.find((r) => r.preset === 'movies')!.count).toBe(count('cinephile'));
    expect(p.breakdown.find((r) => r.preset === 'restaurants')!.count).toBe(count('foodie'));
  });

  it('breakdown: by type, most first, drinks marked as outside the totals, overlap explained', () => {
    const p = computePassport(sample());
    expect(p.breakdown.map((r) => [r.label, r.count])).toEqual([
      ['Restaurants tried', 3], ['Travel destinations visited', 3],
      ['Activities completed', 1], ['Books read', 1], ['Coffees tried', 1], ['Movies watched', 1], ['Other lists', 1], ['Wines tried', 1],
    ]);
    expect(p.breakdown.find((r) => r.preset === 'wines')!.countsTowardTotals).toBe(false);
    expect(p.categoriesOverlap).toBe(true); // the Louvre is in Travel and Things to Do
    // The sum of categories can exceed the total; the total counts each thing once.
    expect(p.breakdown.filter((r) => r.countsTowardTotals).reduce((s, r) => s + r.count, 0)).toBeGreaterThan(p.experiencesCompleted);
  });

  it('cuisines and countries visited stay separate: eating Japanese is not visiting Japan', () => {
    const d = data([item('rest', 'Sushi', true, { id: 'x1' })], { values: { x1: { c_cuisine: 'Japanese' } } });
    const p = computePassport(d);
    expect(p.cuisines.countries).toEqual(['Japan']);
    expect(p.countriesVisited.countries).toEqual([]);
  });

  it('missing and ambiguous details never become progress', () => {
    const p = computePassport(sample());
    expect(p.cuisines).toMatchObject({ countries: ['Italy', 'Japan'], unclear: 1 }); // "Fusion"
    expect(p.coffeeOrigins.countries).toEqual(['Ethiopia']);
  });

  it('item details not on this backend: unavailable, never a misleading zero', () => {
    const p = computePassport(data([item('travel', 'Tokyo', true)], { values: null }));
    expect(p.countriesVisited).toEqual({ available: false, countries: [], missing: 0, unclear: 0 });
    expect(p.cuisines.available).toBe(false);
  });

  it('My Restaurants without its Cuisine table: those places are reported as unsupported, not as missing', () => {
    const p = computePassport(data([], { restaurants: [rest('Diner', 'went_to', { apple_place_id: 'D1' })], restaurantValues: null }));
    expect(p.cuisines).toMatchObject({ available: true, unsupported: 1 });
  });

  it('only confirmed done statuses count (as Apple Notes imports confirm them); renamed or wishlist ones don\'t', () => {
    const custom = { id: 'imp', icon: '🎬' };
    const d = data([
      { ...item('movies', 'Heat', true), list_id: 'imp', status_id: 's-watched' },
      { ...item('movies', 'Ran', true), list_id: 'imp', status_id: 's-seen' },
      { ...item('movies', 'Up', true), list_id: 'imp', status_id: 's-want' },
    ], { lists: [custom], statuses: [{ id: 's-watched', list_id: 'imp', name: 'Watched' }, { id: 's-seen', list_id: 'imp', name: 'Seen it' }, { id: 's-want', list_id: 'imp', name: 'Want to Watch' }] });
    const p = computePassport(d);
    expect(p.experiencesCompleted).toBe(1);
    expect(p.itemsSaved).toBe(3);
  });

  it('a new account: all zero, nothing invented', () => {
    const p = computePassport(data([]));
    expect([p.itemsSaved, p.experiencesCompleted, p.listTypesExplored, p.breakdown.length, p.countriesVisited.countries.length]).toEqual([0, 0, 0, 0, 0]);
  });

  it('opens the person\'s relevant lists', () => {
    const p = computePassport(sample());
    expect(p.breakdown.find((r) => r.preset === 'movies')!.path).toBe('/my-lists/movies');
    expect(p.breakdown.find((r) => r.preset === 'restaurants')!.path).toBe('/my-lists'); // two lists + My Restaurants
  });
});

// ---------------------------------------------------------------------------- screens
let client: QueryClient;
/** My World for one category: its count and the countries listed (jsdom has no WebGL: the list fallback). */
async function worldIn(tab: 'travel' | 'cuisines' | 'coffee') {
  const t = await screen.findByTestId(`world-tab-${tab}`);
  fireEvent.mouseDown(t);
  fireEvent.click(t);
  await screen.findByTestId('globe-fallback');
  const countries = screen.queryAllByTestId('fallback-row').filter((r) => r.querySelector('[aria-label=Completed]')).map((r) => r.querySelector('span span')!.textContent!).sort();
  return { count: screen.getByTestId('world-count').textContent, countries };
}
const renderAt = (path: string, ui: React.ReactNode = null) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/my-passport" element={<MyPassport />} />
          <Route path="*" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('screens', () => {
  beforeEach(() => {
    seq = 0;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.uid = 'me';
    h.fail = false;
    h.fetches = [];
    h.data = { me: sample(), other: data([item('books', 'Other person book', true)]) };
  });

  it('shows the four headline statistics, the breakdown, world and achievements summary', async () => {
    renderAt('/my-passport');
    const stats = await screen.findAllByTestId('passport-stat');
    expect(stats.map((s) => s.textContent)).toEqual(['15Items saved', '10Experiences completed', '6List types explored', '1Countries visited']);
    expect(screen.getAllByTestId('passport-breakdown-row')[0].textContent).toContain('Restaurants tried');
    expect(screen.getByText(/only once in your total/)).toBeTruthy();
    expect(screen.getByText(/don’t count toward your totals/)).toBeTruthy();
    // CP22B: the three geographic categories live in My World (no separate "Around the world" list).
    expect(screen.queryByText('Around the world')).toBeNull();
    expect(await worldIn('travel')).toEqual({ count: '1', countries: ['Japan'] });
    expect(await worldIn('cuisines')).toEqual({ count: '2', countries: ['Italy', 'Japan'] });
    expect(await worldIn('coffee')).toEqual({ count: '1', countries: ['Ethiopia'] });
    expect(screen.getByTestId('passport-achievements').textContent).toMatch(/of 12 badges unlocked/);
  });

  it('a new account gets a friendly start, not fake numbers', async () => {
    h.data = { me: data([]) };
    renderAt('/my-passport');
    expect(await screen.findByTestId('passport-empty')).toBeTruthy();
    expect(screen.queryByTestId('passport-stat')).toBeNull();
  });

  it('saved things but nothing done: real zeros, with a hint', async () => {
    h.data = { me: data([item('movies', 'Dune', false)]) };
    renderAt('/my-passport');
    expect(await screen.findByTestId('passport-no-completed')).toBeTruthy();
    expect((await screen.findAllByTestId('passport-stat'))[1].textContent).toBe('0Experiences completed');
  });

  it('unavailable details show "Unavailable", not 0', async () => {
    h.data = { me: data([item('travel', 'Tokyo', true)], { values: null }) };
    renderAt('/my-passport');
    const stats = await screen.findAllByTestId('passport-stat');
    expect(stats[3].textContent).toBe('–Countries visitedUnavailable on this version');
    expect((await screen.findByTestId('world-count')).textContent).toBe('–');
    expect(screen.getByText(/Country details aren’t available on this version yet/)).toBeTruthy();
  });

  it('a failed read is an error with Try again, never zeros', async () => {
    h.fail = true;
    renderAt('/my-passport');
    expect(await screen.findByTestId('passport-error')).toBeTruthy();
    h.fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findAllByTestId('passport-stat')).toHaveLength(4);
  });

  it('Achievements and My Passport share one fetch', async () => {
    function Both() {
      useAchievements();
      return <ProfilePassport />;
    }
    renderAt('/profile', <Both />);
    await waitFor(() => expect(screen.getByTestId('profile-passport-preview').textContent).toContain('10 experiences'));
    expect(h.fetches).toEqual(['me']);
  });

  it('Profile entry previews the statistics; a new account sees the subtitle', async () => {
    renderAt('/profile', <ProfilePassport />);
    await waitFor(() => expect(screen.getByTestId('profile-passport-preview').textContent).toBe('10 experiences · 15 saved · 1 country'));
    h.data = { me: data([]) };
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    await waitFor(() => expect(screen.getByTestId('profile-passport-preview').textContent).toBe('Your life, one experience at a time.'));
  });

  it('updates after a change (add, status change, delete, Undo all refresh the same entry)', async () => {
    renderAt('/my-passport');
    await screen.findAllByTestId('passport-stat');
    const d = sample();
    d.items = d.items.filter((i) => i.name !== 'Dune'); // deleted
    h.data = { me: d };
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    await waitFor(() => expect(screen.getAllByTestId('passport-stat')[1].textContent).toBe('9Experiences completed'));
    h.data = { me: sample() }; // Undo
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    await waitFor(() => expect(screen.getAllByTestId('passport-stat')[1].textContent).toBe('10Experiences completed'));
  });

  it('per account: another account never sees the previous one\'s statistics', async () => {
    const { unmount } = renderAt('/my-passport');
    await screen.findAllByTestId('passport-stat');
    unmount();
    h.uid = 'other';
    renderAt('/my-passport');
    await waitFor(() => expect(screen.getAllByTestId('passport-stat')[0].textContent).toBe('1Items saved'));
    expect(achievementsKey('me')).not.toEqual(achievementsKey('other'));
    expect(h.fetches).toEqual(['me', 'other']);
  });

  it('is private: signed out, nothing is fetched or shown', async () => {
    h.uid = null;
    renderAt('/my-passport');
    await new Promise((r) => setTimeout(r, 20));
    expect(h.fetches).toEqual([]);
    expect(screen.queryByTestId('passport-stat')).toBeNull();
  });

  it('Profile entry opens My Passport', async () => {
    renderAt('/profile', <ProfilePassport />);
    fireEvent.click(screen.getByRole('link', { name: 'My Passport' }));
    // CP16: the page's tagline was removed (the numbers say what it is); the page heading identifies it.
    expect(await screen.findByRole('heading', { level: 1, name: 'My Passport' })).toBeTruthy();
  });
});

describe('the referral Afiyeat Passport is untouched and clearly separate', () => {
  const profile = readFileSync('src/pages/Profile.tsx', 'utf8');
  const app = readFileSync('src/App.tsx', 'utf8');
  it('keeps its route and its own Profile entry, labelled as inviting friends', () => {
    expect(app).toMatch(/path="\/passport"/);
    expect(app).toMatch(/path="\/my-passport"/);
    expect(profile).toMatch(/navigate\('\/passport'\)/);
    expect(profile).toContain('Invite friends');
    expect(profile).toContain('Afiyeat Passport: collect a stamp for each friend who joins.');
  });
  it('Profile shows My Passport, then Achievements, then the referral card', () => {
    const order = ['<ProfilePassport />', '<ProfileAchievements />', "navigate('/passport')"].map((t) => profile.indexOf(t));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('wording', () => {
  it('"an Origin", "a Country"', async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.uid = 'me'; h.fail = false;
    h.data = { me: data([item('beans', 'Bean', true), item('travel', 'Lima', true)]) };
    renderAt('/my-passport');
    await worldIn('travel');
    expect(within(screen.getByTestId('my-world')).getByText(/1 without a Country yet/)).toBeTruthy();
    await worldIn('coffee');
    expect(within(screen.getByTestId('my-world')).getByText(/1 without an Origin yet/)).toBeTruthy();
  });
});
