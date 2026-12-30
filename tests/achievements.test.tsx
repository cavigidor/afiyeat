/**
 * CP6: achievements and badges - definitions, counting rules, conservative country matching, unlocks
 * celebrated once, private per-account progress, and the screens.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AchievementData, ItemRow } from '@/lib/achievements/compute';

const h = vi.hoisted(() => ({ uid: 'me', data: null as unknown, fail: false, fetches: [] as string[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.uid ? { id: h.uid } : null, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('@/lib/achievements/data', () => ({
  fetchAchievementData: async (uid: string) => {
    h.fetches.push(uid);
    if (h.fail) throw new Error('offline');
    return (h.data as Record<string, AchievementData>)[uid] ?? (h.data as AchievementData);
  },
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }) },
}));

import { BADGES, tierFor, nextThreshold, progressToNext } from '@/lib/achievements/definitions';
import { computeAchievements, experiencesOf, identityText, isDoneStatus } from '@/lib/achievements/compute';
import { coffeeOrigin, cuisineCountry, travelCountry } from '@/lib/achievements/normalize';
import { reconcileUnlocks } from '@/lib/achievements/seen';
import { achievementsKey } from '@/hooks/useAchievements';
import Achievements from '@/pages/Achievements';
import { ProfileAchievements } from '@/components/achievements/ProfileAchievements';
import { AchievementWatcher } from '@/components/achievements/AchievementWatcher';

// ---------------------------------------------------------------------------- fixtures
let seq = 0;
const LISTS = {
  rest: { id: 'rest', icon: '🍽️' }, movies: { id: 'movies', icon: '🎬' }, books: { id: 'books', icon: '📚' }, shows: { id: 'shows', icon: '📺' },
  travel: { id: 'travel', icon: '🌍' }, things: { id: 'things', icon: '🎟️' }, beans: { id: 'beans', icon: '🫘' }, cafes: { id: 'cafes', icon: '☕' },
  legacy: { id: 'legacy', icon: '📋' },
};
const STATUS: Record<string, [string, string]> = {
  rest: ['Want to Go', 'Been'], movies: ['Want to Watch', 'Watched'], books: ['Want to Read', 'Read'], shows: ['Watching', 'Finished'],
  travel: ['Planned', 'Visited'], things: ['Want to Do', 'Done'], beans: ['Want to Try', 'Tried'], cafes: ['Want to Go', 'Been'], legacy: ['To Do', 'Done'],
};
const statuses = Object.entries(STATUS).flatMap(([list, [want, done]]) => [
  { id: `${list}-want`, list_id: list, name: want }, { id: `${list}-done`, list_id: list, name: done },
]);

function item(list: keyof typeof LISTS, name: string, done: boolean, over: Partial<ItemRow> = {}): ItemRow {
  return { id: `i${++seq}`, list_id: list, name, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: `${list}-${done ? 'done' : 'want'}`, ...over };
}
function data(items: ItemRow[], over: Partial<AchievementData> = {}): AchievementData {
  return { restaurants: [], lists: Object.values(LISTS), statuses, items, values: {}, ...over };
}
const many = (list: keyof typeof LISTS, k: number, done = true) => Array.from({ length: k }, (_, i) => item(list, `${list} ${done ? 'done' : 'wish'} ${i}`, done));
const badge = (d: AchievementData, id: string) => computeAchievements(d).badges.find((b) => b.badge.id === id)!;

beforeEach(() => {
  seq = 0;
  h.uid = 'me';
  h.fail = false;
  h.fetches = [];
  h.data = data([]);
  localStorage.clear();
});

// ---------------------------------------------------------------------------- definitions
describe('badge definitions', () => {
  it('has the 12 families: 3 general, 9 for list types, with the specified thresholds', () => {
    expect(BADGES.map((b) => [b.id, b.group, b.presetKey ?? null, b.thresholds])).toEqual([
      ['explorer', 'general', null, [10, 50, 150, 500]],
      ['collector', 'general', null, [25, 100, 250, 1000]],
      ['renaissance', 'general', null, [2, 4, 6, 10]],
      ['foodie', 'preset', 'restaurants', [10, 25, 100, 250]],
      ['around_the_world', 'preset', 'restaurants', [5, 10, 25, 50]],
      ['cafe_hopper', 'preset', 'coffee_shops', [5, 15, 50, 100]],
      ['bean_explorer', 'preset', 'coffee_beans', [3, 5, 10, 20]],
      ['globetrotter', 'preset', 'travel', [3, 10, 25, 50]],
      ['cinephile', 'preset', 'movies', [10, 50, 150, 500]],
      ['series_master', 'preset', 'shows', [5, 15, 30, 75]],
      ['bookworm', 'preset', 'books', [5, 15, 50, 100]],
      ['adventurer', 'preset', 'things_to_do', [5, 15, 30, 75]],
    ]);
    // Nothing about drinking alcohol.
    expect(BADGES.some((b) => ['wines', 'beers', 'drinks', 'bars_nightlife'].includes(b.presetKey ?? ''))).toBe(false);
  });

  it.each(BADGES.map((b) => [b.id, b.thresholds] as const))('%s: every threshold starts its tier exactly, and next-tier progress is right', (_id, t) => {
    expect(tierFor(0, t)).toBe(0);
    t.forEach((min, i) => {
      expect(tierFor(min - 1, t)).toBe(i);
      expect(tierFor(min, t)).toBe(i + 1);
      expect(nextThreshold(min - 1, t)).toBe(min);
    });
    expect(nextThreshold(t[3], t)).toBeNull();
    expect(progressToNext(t[3] + 5, t)).toBe(1);
    expect(progressToNext(t[0], t)).toBe(0);
    expect(progressToNext(Math.round((t[0] + t[1]) / 2), t)).toBeCloseTo((Math.round((t[0] + t[1]) / 2) - t[0]) / (t[1] - t[0]));
  });
});

// ---------------------------------------------------------------------------- normalisation
describe('countries, conservatively', () => {
  it('cuisine -> the cuisine\'s country; regions, mixes and styles count for nothing', () => {
    expect(cuisineCountry('Italian')).toBe('Italy');
    expect(cuisineCountry('Turkish')).toBe('Türkiye');
    expect(cuisineCountry('japanese cuisine')).toBe('Japan');
    expect(cuisineCountry('Mexican food')).toBe('Mexico');
    expect(cuisineCountry('Sichuan')).toBe('China');
    expect(cuisineCountry('Sri Lankan')).toBe('Sri Lanka');
    expect(cuisineCountry('Italian & Sicilian')).toBe('Italy');
    for (const v of ['Asian', 'Mediterranean', 'European', 'Fusion', 'Japanese fusion', 'Pan-Asian', 'Latin', 'Middle Eastern', 'Peruvian & Japanese', 'Pizza', 'Nikkei', '', 'Chicago']) {
      expect(cuisineCountry(v), v).toBeNull();
    }
    expect(cuisineCountry(undefined)).toBeNull();
  });

  it('travel country -> the country visited, with aliases', () => {
    expect(travelCountry('Japan')).toBe('Japan');
    expect(travelCountry('USA')).toBe('United States');
    expect(travelCountry('Turkey')).toBe('Türkiye');
    expect(travelCountry('Kyoto, Japan')).toBe('Japan');
    expect(travelCountry('Georgia, USA')).toBe('United States');
    expect(travelCountry('Holland')).toBe('Netherlands');
    for (const v of ['Europe', 'Narnia', 'Asia', '']) expect(travelCountry(v), v).toBeNull();
  });

  it('coffee origin -> where it was grown; blends and unknowns count for nothing', () => {
    expect(coffeeOrigin('Ethiopia')).toBe('Ethiopia');
    expect(coffeeOrigin('Yirgacheffe')).toBe('Ethiopia');
    expect(coffeeOrigin('Colombia El Paraíso')).toBe('Colombia');
    expect(coffeeOrigin('Kenya AA Kiambu')).toBe('Kenya');
    for (const v of ['Ethiopia & Kenya', 'House blend', 'Single origin', 'Portland']) expect(coffeeOrigin(v), v).toBeNull();
  });
});

// ---------------------------------------------------------------------------- counting
describe('counting rules', () => {
  it('only items actually marked done count as experiences; wishlist counts for Collector only', () => {
    const d = data([...many('movies', 12, true), ...many('movies', 8, false)]);
    expect(badge(d, 'explorer').count).toBe(12);
    expect(badge(d, 'cinephile').count).toBe(12);
    expect(badge(d, 'collector').count).toBe(20);
    expect(badge(d, 'explorer').tier).toBe(1);
  });

  it('the same place in Travel and Things to Do is one experience; two branches of a chain are two', () => {
    const d = data([
      item('travel', 'Art Institute', true, { apple_place_id: 'P1' }),
      item('things', 'Art Institute of Chicago', true, { apple_place_id: 'P1' }),
      item('rest', 'Starbucks', true, { apple_place_id: 'S1' }),
      item('rest', 'Starbucks', true, { apple_place_id: 'S2' }),
    ], {
      restaurants: [{ id: 'r1', name: 'Starbucks', address: null, latitude: null, longitude: null, apple_place_id: 'S1', place_id: null, category: 'Restaurant', status: 'went_to' }],
    });
    expect(badge(d, 'explorer').count).toBe(3);
    expect(badge(d, 'collector').count).toBe(3);
    expect(badge(d, 'foodie').count).toBe(2);
    expect(badge(d, 'adventurer').count).toBe(1);
  });

  it('without IDs, names plus addresses decide; the same book (by ISBN) in two lists is one', () => {
    const d = data([
      item('rest', 'Lou Malnati’s', true, { address: '439 N Wells St' }),
      item('rest', 'Lou Malnati’s', true, { address: '1120 N State St' }),
      item('books', 'Dune', true), item('books', 'Dune (paperback)', true),
    ], { values: {} });
    const ids = d.items.filter((i) => i.list_id === 'books').map((i) => i.id);
    d.values = { [ids[0]]: { c_isbn: '978-0441013593' }, [ids[1]]: { c_isbn: '9780441013593' } };
    expect(badge(d, 'foodie').count).toBe(2);
    expect(badge(d, 'bookworm').count).toBe(1);
  });

  it('My Restaurants: Been There counts, To Go doesn\'t; a café there goes to Café Hopper by its Apple category', () => {
    const row = (id: string, status: string, category = 'Restaurant') => ({ id, name: id, address: `${id} St`, latitude: null, longitude: null, apple_place_id: null, place_id: null, category, status });
    const d = data([], { restaurants: [row('a', 'went_to'), row('b', 'to_go'), row('c', 'went_to', 'Cafe')] });
    expect(badge(d, 'foodie').count).toBe(1);
    expect(badge(d, 'cafe_hopper').count).toBe(1);
    expect(badge(d, 'explorer').count).toBe(2);
  });

  it('customised statuses: only names that clearly mean done count', () => {
    expect(isDoneStatus('Been There')).toBe(true);
    expect(isDoneStatus('  watched ')).toBe(true);
    for (const s of ['Loved it', 'Seen it', 'Want to Go', 'Watching', 'Planned', '']) expect(isDoneStatus(s), s).toBe(false);
    // CP15: 'Seen' and 'Went' are plain done words, recognised everywhere (src/lib/statusMeaning.ts).
    for (const s of ['Seen', 'Went']) expect(isDoneStatus(s), s).toBe(true);
    const custom = data([item('movies', 'Heat', true, { status_id: 'mv-loved' })], { statuses: [...statuses, { id: 'mv-loved', list_id: 'movies', name: 'Loved it' }] });
    expect(badge(custom, 'cinephile').count).toBe(0);
  });

  it('legacy 📋 lists count for Explorer and Collector but never for a list-type badge (no guessing by name)', () => {
    const d = data([item('legacy', 'Restaurant Week dinner', true), item('legacy', 'Read Dune', true)]);
    expect(badge(d, 'explorer').count).toBe(2);
    expect(badge(d, 'foodie').count).toBe(0);
    expect(badge(d, 'bookworm').count).toBe(0);
  });

  it('drinks, wines, beers and bars never add to completion badges (still saved items for Collector)', () => {
    const lists = [...Object.values(LISTS), { id: 'wines', icon: '🍷' }, { id: 'bars', icon: '🍹' }];
    const st = [...statuses, { id: 'wines-done', list_id: 'wines', name: 'Tried' }, { id: 'bars-done', list_id: 'bars', name: 'Been' }];
    const items = [
      ...Array.from({ length: 6 }, (_, i) => ({ ...item('movies', `w${i}`, true), list_id: 'wines', status_id: 'wines-done' })),
      ...Array.from({ length: 6 }, (_, i) => ({ ...item('movies', `b${i}`, true), list_id: 'bars', status_id: 'bars-done', address: `${i} Main` })),
    ];
    const d = data(items, { lists, statuses: st });
    expect(badge(d, 'explorer').count).toBe(0);
    expect(badge(d, 'renaissance').count).toBe(0);
    expect(badge(d, 'collector').count).toBe(12);
  });

  it('Renaissance counts list types with at least 5 different completed things', () => {
    const d = data([...many('movies', 5), ...many('books', 5), ...many('shows', 4), ...many('things', 6, false)]);
    expect(badge(d, 'renaissance')).toMatchObject({ count: 2, tier: 1, next: 4 });
  });

  it('Around the World: completed restaurants with one country\'s cuisine; repeats once; Italian in Chicago is Italy', () => {
    const items = [
      item('rest', 'Osteria A', true, { address: 'Chicago' }), item('rest', 'Osteria B', true), item('rest', 'Ankara Grill', true),
      item('rest', 'Noodle Bar', true), item('rest', 'Mystery', true), item('rest', 'Trattoria wish', false),
    ];
    const d = data(items, { restaurants: [{ id: 'mr', name: 'x', address: null, latitude: null, longitude: null, apple_place_id: null, place_id: null, category: 'Restaurant', status: 'went_to' }] });
    d.values = { [items[0].id]: { c_cuisine: 'Italian' }, [items[1].id]: { c_cuisine: 'italian' }, [items[2].id]: { c_cuisine: 'Turkish' }, [items[3].id]: { c_cuisine: 'Asian' }, [items[5].id]: { c_cuisine: 'Mexican' } };
    const b = badge(d, 'around_the_world');
    expect(b.found).toEqual(['Italy', 'Türkiye']);
    expect(b.count).toBe(2);
    expect(b.note).toContain('1 restaurant you’ve been to has no Cuisine yet');
    expect(b.note).toContain('1 cuisine couldn’t be matched to one country');
    expect(b.note).toContain('My Restaurants have no Cuisine field');
  });

  it('Globetrotter uses Travel\'s Country on visited places only - never cuisines', () => {
    const items = [item('travel', 'Kyoto trip', true), item('travel', 'Osaka', true), item('travel', 'Lisbon', false), item('rest', 'Sushi place', true)];
    const d = data(items);
    d.values = { [items[0].id]: { c_country: 'Japan' }, [items[1].id]: { c_country: 'Osaka, Japan' }, [items[2].id]: { c_country: 'Portugal' }, [items[3].id]: { c_cuisine: 'Japanese', c_country: 'Peru' } };
    expect(badge(d, 'globetrotter')).toMatchObject({ count: 1, found: ['Japan'] });
    expect(badge(d, 'around_the_world')).toMatchObject({ count: 1, found: ['Japan'] });
  });

  it('Bean Explorer reads Origin on Tried coffees - never the roaster', () => {
    const items = [item('beans', 'Guji', true), item('beans', 'Huila', true), item('beans', 'Blend', true), item('beans', 'Kenya AA', false), item('beans', 'Local roast', true)];
    const d = data(items);
    d.values = {
      [items[0].id]: { c_origin: 'Ethiopia', c_roaster: 'Intelligentsia, United States' },
      [items[1].id]: { c_origin: 'Colombia' },
      [items[2].id]: { c_origin: 'Ethiopia & Brazil' },
      [items[3].id]: { c_origin: 'Kenya' },
      [items[4].id]: { c_roaster: 'Portland, USA' },
    };
    expect(badge(d, 'bean_explorer')).toMatchObject({ count: 2, found: ['Colombia', 'Ethiopia'] });
  });

  it('without item details on the backend, the detail badges say so instead of showing 0; the rest work', () => {
    const d = data(many('movies', 10), { values: null });
    for (const id of ['around_the_world', 'bean_explorer', 'globetrotter']) {
      expect(badge(d, id)).toMatchObject({ available: false, tier: 0 });
      expect(badge(d, id).note).toMatch(/isn’t available/);
    }
    expect(badge(d, 'cinephile')).toMatchObject({ available: true, tier: 1 });
  });

  it('progress follows completion, edits, deletion and Undo (recalculated from records)', () => {
    const items = many('books', 4, true);
    const extra = item('books', 'Fifth', false);
    expect(badge(data([...items, extra]), 'bookworm').tier).toBe(0);
    extra.status_id = 'books-done'; // marked Read
    expect(badge(data([...items, extra]), 'bookworm').tier).toBe(1);
    extra.name = 'Fifth, renamed'; // edited - still one book
    expect(badge(data([...items, extra]), 'bookworm').count).toBe(5);
    expect(badge(data(items), 'bookworm').tier).toBe(0); // deleted / undone
  });

  it('an empty account has every badge locked at 0', () => {
    const r = computeAchievements(data([]));
    expect(r.unlockedFamilies).toBe(0);
    expect(r.badges.every((b) => b.tier === 0 && b.count === 0 && b.next === b.badge.thresholds[0])).toBe(true);
  });
});

// ---------------------------------------------------------------------------- unlocks
describe('unlocks are shown once', () => {
  it('the first count is a quiet baseline; a new tier is reported once; going down and back up doesn\'t repeat', () => {
    const at = (k: number) => computeAchievements(data(many('movies', k))).badges;
    expect(reconcileUnlocks('me', at(60))).toEqual([]); // history: no animations
    expect(reconcileUnlocks('me', at(60))).toEqual([]);
    expect(reconcileUnlocks('me', at(150))).toEqual(expect.arrayContaining([{ badgeId: 'cinephile', tier: 3 }, { badgeId: 'explorer', tier: 3 }]));
    expect(reconcileUnlocks('me', at(150))).toEqual([]);
    expect(reconcileUnlocks('me', at(20))).toEqual([]);
    expect(reconcileUnlocks('me', at(150))).toEqual([]);
    // Per account.
    expect(reconcileUnlocks('someone-else', at(150))).toEqual([]);
  });

  function renderWatcher(client: QueryClient) {
    return render(<QueryClientProvider client={client}><MemoryRouter><AchievementWatcher /></MemoryRouter></QueryClientProvider>);
  }

  it('the watcher celebrates a newly earned tier once, after a list change, and can be dismissed at once', async () => {
    h.data = data(many('books', 4));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWatcher(client);
    await waitFor(() => expect(h.fetches).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull(); // first count: no retroactive celebration
    h.data = data(many('books', 5));
    act(() => client.setQueryData(['custom_list_items', 'books'], [{}])); // a list refreshed after a change
    const dialog = await screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' }, { timeout: 4000 });
    expect(h.fetches).toHaveLength(2);
    expect(dialog.className).toContain('motion-safe:'); // reduced motion: no animation classes apply
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ---------------------------------------------------------------------------- screens
function renderAt(path: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/achievements" element={<Achievements />} />
            <Route path="/profile" element={<ProfileAchievements />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('Achievements screen', () => {
  it('shows overall progress, general and list-type sections, locked badges with their progress', async () => {
    h.data = data([...many('movies', 60), ...many('books', 3)]);
    renderAt('/achievements');
    expect(await screen.findByText('3 of 12 badges unlocked')).toBeTruthy(); // Explorer Silver, Collector Bronze, Cinephile Silver
    const general = screen.getByRole('region', { name: 'General' });
    expect(within(general).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Explorer, Silver', 'Collector, Bronze', 'Renaissance, locked']);
    const byType = screen.getByRole('region', { name: 'By list type' });
    expect(within(byType).getAllByRole('button')).toHaveLength(9);
    expect(within(byType).getByRole('button', { name: 'Bookworm, locked' }).textContent).toContain('3 / 5');
    expect(screen.getByText('Only you can see your achievements.')).toBeTruthy();
  });

  it('a badge\'s details: tier, progress, all four tiers, next milestone and an action', async () => {
    h.data = data(many('movies', 60));
    renderAt('/achievements');
    fireEvent.click(await screen.findByRole('button', { name: 'Cinephile, Silver' }));
    const d = await screen.findByTestId('badge-detail');
    expect(within(d).getAllByText('Silver')[0].tagName).toBe('P');
    expect(within(d).getByText('60 movies')).toBeTruthy();
    expect(within(d).getByText('90 more movies for Gold')).toBeTruthy();
    const tiers = within(d).getByRole('region', { name: 'Tiers' });
    expect(within(tiers).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Bronze10 movies', 'Silver50 movies', 'Gold150 movies', 'Master500 movies']);
    expect(within(tiers).getAllByLabelText('Earned')).toHaveLength(2);
    expect(within(d).getByRole('button', { name: 'Start a list' })).toBeTruthy();
  });

  it('opens straight on a badge from a list (?badge=)', async () => {
    h.data = data([]);
    renderAt('/achievements?badge=around_the_world');
    const d = await screen.findByTestId('badge-detail');
    expect(within(d).getByText('Around the World')).toBeTruthy();
    expect(within(d).getByText(/Fill in Cuisine/)).toBeTruthy();
  });

  it('an empty account gets a way to start, not a wall of cards', async () => {
    renderAt('/achievements');
    expect(await screen.findByText(/to earn your first badges/)).toBeTruthy();
    expect(screen.getByText('0 of 12 badges unlocked')).toBeTruthy();
  });

  it('a failed read is an error with Try again - never shown as zero progress', async () => {
    h.fail = true;
    renderAt('/achievements');
    expect(await screen.findByText('Couldn’t load your progress')).toBeTruthy();
    expect(screen.queryByText(/badges unlocked/)).toBeNull();
    h.fail = false;
    h.data = data(many('movies', 10));
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('2 of 12 badges unlocked')).toBeTruthy();
  });

  it('switching accounts never shows the previous account\'s progress', async () => {
    h.data = { me: data(many('movies', 60)), other: data([]) };
    const { client, unmount } = renderAt('/achievements');
    expect(await screen.findByText('3 of 12 badges unlocked')).toBeTruthy();
    unmount();
    h.uid = 'other';
    renderAt('/achievements', client);
    expect(await screen.findByText('0 of 12 badges unlocked')).toBeTruthy();
    expect(h.fetches).toEqual(['me', 'other']);
    expect(achievementsKey('me')).not.toEqual(achievementsKey('other'));
  });
});

describe('Profile entry', () => {
  it('previews up to three of the highest-tier badges and links to Achievements', async () => {
    h.data = data([...many('movies', 160), ...many('books', 20), ...many('shows', 6), ...many('things', 5)]);
    renderAt('/profile');
    const card = await screen.findByRole('link', { name: 'Achievements' });
    await waitFor(() => expect(within(card).getByTestId('profile-badges').children).toHaveLength(3));
    expect(card.textContent).toContain('of 12 unlocked');
  });
});

// ---------------------------------------------------------------------------- CP7 fix A: identities
describe('telling saved things apart (CP7)', () => {
  const keysOf = (items: ItemRow[], values: AchievementData['values'] = {}) => experiencesOf(data(items, { values })).map((e) => e.key);

  it('keeps titles in every script, and folds only accents on Latin letters', () => {
    expect(identityText('千と千尋の神隠し')).toBe('千と千尋の神隠し');
    expect(identityText('Трудно быть богом')).toBe('трудно быть богом');
    expect(identityText('नमस्ते')).toBe('नमस्ते');
    expect(identityText('Amélie!')).toBe('amelie');
    expect(identityText('ＴＯＫＹＯ　Story')).toBe('tokyo story');
    expect(identityText(2001)).toBe('2001');
    expect(identityText(Number.NaN)).toBe('');
  });

  it('does not merge distinct international titles', () => {
    const items = [
      item('movies', '千と千尋の神隠し', true), item('movies', 'もののけ姫', true), item('movies', '기생충', true),
      item('movies', 'Сталкер', true), item('movies', 'Солярис', true), item('movies', 'पथेर पांचाली', true),
    ];
    expect(new Set(keysOf(items)).size).toBe(6);
    expect(badge(data(items), 'collector').count).toBe(6);
  });

  it('does not merge marks that change meaning outside Latin script', () => {
    // Hindi: different vowel signs are different words; Japanese: dakuten makes a different kana.
    expect(new Set(keysOf([item('books', 'कल', true), item('books', 'काल', true), item('books', 'किल', true)])).size).toBe(3);
    expect(new Set(keysOf([item('shows', 'はな', true), item('shows', 'ばな', true)])).size).toBe(2);
  });

  it('keeps same-title movies with different years apart, whether the year is saved as text or a number', () => {
    const a = item('movies', 'Dune', true), b = item('movies', 'Dune', true), c = item('movies', 'Dune', true);
    const keys = keysOf([a, b, c], { [a.id]: { c_year: 1984 }, [b.id]: { c_year: 2021 }, [c.id]: { c_year: '2021' } });
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]); // the same film saved twice still counts once
  });

  it('still merges the same title saved twice, ignoring case, spacing and Latin accents', () => {
    expect(new Set(keysOf([item('movies', 'Amélie', true), item('movies', 'amelie ', true)])).size).toBe(1);
    expect(new Set(keysOf([item('movies', '千と千尋の神隠し', true), item('movies', '千と千尋の神隠し', true)])).size).toBe(1);
  });

  it('never merges items whose names have no letters or digits', () => {
    expect(new Set(keysOf([item('movies', '🎬', true), item('movies', '🍿', true), item('legacy', '!!!', true)])).size).toBe(3);
  });
});

// ---------------------------------------------------------------------------- CP7 fix B: watcher
describe('the unlock queue belongs to one account (CP7)', () => {
  function mount(client: QueryClient) {
    const tree = () => <QueryClientProvider client={client}><MemoryRouter><AchievementWatcher /></MemoryRouter></QueryClientProvider>;
    const r = render(tree());
    return { rerender: () => r.rerender(tree()) };
  }

  async function earnBookworm(client: QueryClient) {
    await waitFor(() => expect(h.fetches.filter((u) => u === h.uid)).toHaveLength(1));
    (h.data as Record<string, AchievementData>)[h.uid] = data(many('books', 5));
    act(() => client.setQueryData(['custom_list_items', 'books'], [{}]));
    return screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' }, { timeout: 4000 });
  }

  it('signing out hides a pending celebration, and it never reaches the next account', async () => {
    h.data = { me: data(many('books', 4)), other: data(many('books', 4)) };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = mount(client);
    await earnBookworm(client);
    h.uid = '';
    view.rerender();
    expect(screen.queryByRole('dialog')).toBeNull();
    h.uid = 'other';
    view.rerender();
    await waitFor(() => expect(h.fetches).toContain('other'));
    await act(async () => { await new Promise((res) => setTimeout(res, 50)); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('switching accounts directly drops the previous account\'s queue', async () => {
    h.data = { me: data(many('books', 4)), other: data([]) };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = mount(client);
    await earnBookworm(client);
    h.uid = 'other';
    view.rerender();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(h.fetches).toContain('other'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renaming a list\'s status recalculates progress', async () => {
    const movieStatuses = (done: string) => statuses.map((s) => (s.id === 'movies-want' ? { ...s, name: done } : s));
    h.data = { me: data(many('movies', 10, false)) };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['custom_list_statuses', 'movies'], movieStatuses('Want to Watch')); // the open list's statuses
    mount(client);
    await waitFor(() => expect(h.fetches).toHaveLength(1));
    expect(computeAchievements(client.getQueryData(achievementsKey('me')) as never).badges.find((b) => b.badge.id === 'cinephile')!.count).toBe(0);
    // The person renames "Want to Watch" to "Watched": every item in that status is now done.
    (h.data as Record<string, AchievementData>).me = data(many('movies', 10, false), { statuses: movieStatuses('Watched') });
    act(() => { void client.invalidateQueries({ queryKey: ['custom_list_statuses', 'movies'] }); });
    await waitFor(() => expect(h.fetches).toHaveLength(2), { timeout: 4000 });
    await waitFor(() => expect(computeAchievements(client.getQueryData(achievementsKey('me')) as never).badges.find((b) => b.badge.id === 'cinephile')!.count).toBe(10));
    expect(await screen.findByRole('dialog', { name: /Bronze unlocked/ }, { timeout: 4000 })).toBeTruthy();
  }, 12_000);
});

// ---------------------------------------------------------------------------- CP9: My Restaurants Cuisine
describe('Around the World with My Restaurants Cuisine (CP9)', () => {
  const mr = (id: string, name: string, status: 'went_to' | 'to_go', over: Partial<AchievementData['restaurants'][number]> = {}) =>
    ({ id, name, address: null, latitude: null, longitude: null, apple_place_id: null, place_id: null, category: 'Restaurant', status, ...over });

  it('completed My Restaurants places count their Cuisine; to-go ones and blanks do not', () => {
    const d = data([], {
      restaurants: [mr('a', 'Som Tam', 'went_to'), mr('b', 'Luigi', 'went_to'), mr('c', 'Taco Wish', 'to_go'), mr('d', 'No cuisine yet', 'went_to')],
      restaurantValues: { a: { c_cuisine: 'Thai' }, b: { c_cuisine: 'Italian' }, c: { c_cuisine: 'Mexican' } },
    });
    const b = badge(d, 'around_the_world');
    expect(b.found).toEqual(['Italy', 'Thailand']);
    expect(b.note).toContain('1 restaurant you’ve been to has no Cuisine yet');
    expect(b.note ?? '').not.toContain('My Restaurants have no Cuisine field');
  });

  it('never guesses a cuisine from the name or address', () => {
    const d = data([], { restaurants: [mr('a', 'Thai Basil', 'went_to', { address: 'Little Italy, NYC' })], restaurantValues: {} });
    expect(badge(d, 'around_the_world').count).toBe(0);
  });

  it('a place in both My Restaurants and a Restaurants list counts once, and is "missing" only if neither has a Cuisine', () => {
    const listCopy = item('rest', 'Som Tam', true, { apple_place_id: 'P1' });
    const onlyMine = mr('a', 'Som Tam', 'went_to', { apple_place_id: 'P1' });
    const both = data([listCopy], { restaurants: [onlyMine], restaurantValues: { a: { c_cuisine: 'Thai' } } });
    both.values = {};
    expect(badge(both, 'around_the_world')).toMatchObject({ count: 1, found: ['Thailand'] });
    expect(badge(both, 'around_the_world').note ?? '').not.toContain('no Cuisine yet');
    expect(badge(both, 'foodie').count).toBe(1);
    // Different cuisines on the two copies: still one place - the first recognisable one counts.
    both.values = { [listCopy.id]: { c_cuisine: 'Lao' } };
    expect(badge(both, 'around_the_world').count).toBe(1);
  });

  it('where the details table does not exist, behaves as before and explains why', () => {
    const d = data([], { restaurants: [mr('a', 'Som Tam', 'went_to')], restaurantValues: null });
    const b = badge(d, 'around_the_world');
    expect(b.count).toBe(0);
    expect(b.note).toContain('My Restaurants have no Cuisine field');
  });
});
