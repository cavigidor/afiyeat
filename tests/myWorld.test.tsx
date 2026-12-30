/**
 * CP22A My World: the data behind the globe and the section around it.
 * - The adapter uses My Passport's records and rules: the highlighted countries are exactly My Passport's
 *   countries for each category; saved isn't completed; duplicates count once; unclear values never count;
 *   a cuisine is never a visit and a roaster is never an origin.
 * - The section: category and colour changes update the globe in place (no remount, no camera move), the
 *   colour is a saved appearance preference only, country details and search (small countries too), and
 *   the list fallback without WebGL.
 * The renderer itself (WebGL, gestures, lifecycle) is exercised in a real browser: scripts/globe/acceptance.mjs.
 */
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { forwardRef, useEffect, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computePassport } from '@/lib/achievements/passport';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { computeWorld, highlightedA3 } from '@/lib/globe/world';
import { DEFAULT_HIGHLIGHT, HIGHLIGHT_KEY, HIGHLIGHT_SWATCHES, contrast, LAND_HEX, usableHighlight } from '@/lib/globe/highlightColor';
import { syntheticWorldData, type WorldDistribution } from '@/demo/globePreview/syntheticWorld';

const g = vi.hoisted(() => ({
  mounts: 0, unmounts: 0, props: [] as Array<Record<string, unknown>>, flyTo: vi.fn(), reset: vi.fn(), onSelect: null as null | ((c: unknown) => void),
}));
vi.mock('@/components/globe/GlobeCanvas', () => {
  const Fake = forwardRef<unknown, Record<string, unknown>>(function Fake(props, ref) {
    useImperativeHandle(ref, () => ({ flyTo: g.flyTo, reset: g.reset, goTo: vi.fn(), zoomBy: vi.fn(), stats: () => null, view: () => null, loseContext: () => false }));
    useEffect(() => { g.mounts += 1; (props.onStatus as (s: string) => void)('ready'); return () => { g.unmounts += 1; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
    g.props.push(props);
    g.onSelect = props.onSelect as (c: unknown) => void;
    return <div data-testid="fake-globe" />;
  });
  return { default: Fake, GlobeCanvas: Fake };
});

import { MyWorld } from '@/components/globe/MyWorld';

const last = () => g.props[g.props.length - 1];
const atlas = JSON.parse(readFileSync('src/components/globe/assets/countries.json', 'utf8')) as { countries: Array<{ a3: string; id: number }> };
const meta = (a3: string) => atlas.countries.find((c) => c.a3 === a3);

beforeEach(() => { g.mounts = 0; g.unmounts = 0; g.props = []; g.flyTo.mockReset(); g.reset.mockReset(); localStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

// ---- data ---------------------------------------------------------------------------------------------

function data(rows: Array<{ list: 'travel' | 'food' | 'food2' | 'coffee'; name: string; done: boolean; value?: string; address?: string }>, restaurants: AchievementData['restaurants'] = []): AchievementData {
  const L = { travel: ['🌍', 'Planned', 'Visited', 'c_country'], food: ['🍽️', 'Want to Go', 'Been', 'c_cuisine'], food2: ['🍽️', 'Want to Go', 'Been', 'c_cuisine'], coffee: ['🫘', 'Want to Try', 'Tried', 'c_origin'] } as const;
  const lists = Object.entries(L).map(([id, [icon]]) => ({ id, icon }));
  const statuses = Object.entries(L).flatMap(([id, [, a, b]]) => [{ id: `${id}-0`, list_id: id, name: a }, { id: `${id}-1`, list_id: id, name: b }]);
  const values: Record<string, Record<string, string>> = {};
  const items = rows.map((r, i) => {
    const id = `i${i}`;
    if (r.value) values[id] = { [L[r.list][3]]: r.value };
    return { id, list_id: r.list, name: r.name, address: r.address ?? null, latitude: null, longitude: null, apple_place_id: null, status_id: `${r.list}-${r.done ? 1 : 0}` };
  });
  return { restaurants, lists, statuses, items, values, restaurantValues: {} };
}

describe('the globe’s data is My Passport’s data', () => {
  it.each<WorldDistribution>(['empty', 'limited', 'substantial', 'incomplete'])('%s: same countries, missing and unclear counts as My Passport and the badges', (d) => {
    const records = syntheticWorldData(d);
    const world = computeWorld(records);
    const passport = computePassport(records);
    const badges = computeAchievements(records).badges;
    expect(world.travel.completedCountries).toEqual(passport.countriesVisited.countries);
    expect(world.cuisines.completedCountries).toEqual(passport.cuisines.countries);
    expect(world.coffee.completedCountries).toEqual(passport.coffeeOrigins.countries);
    for (const [w, p] of [[world.travel, passport.countriesVisited], [world.cuisines, passport.cuisines], [world.coffee, passport.coffeeOrigins]] as const) {
      expect([w.missing, w.unclear]).toEqual([p.missing, p.unclear]);
    }
    expect(world.travel.completedCountries).toEqual(badges.find((b) => b.badge.metric === 'countriesVisited')!.found);
    expect(world.cuisines.completedCountries).toEqual(badges.find((b) => b.badge.metric === 'cuisineCountries')!.found);
    expect(world.coffee.completedCountries).toEqual(badges.find((b) => b.badge.metric === 'coffeeOrigins')!.found);
  });

  it('saved but not completed is listed, never highlighted', () => {
    const w = computeWorld(data([{ list: 'travel', name: 'Reykjavík', done: false, value: 'Iceland' }]));
    expect(w.travel.completedCountries).toEqual([]);
    expect(highlightedA3(w.travel)).toEqual([]);
    expect(w.travel.countries.get('Iceland')!.saved.map((e) => e.name)).toEqual(['Reykjavík']);
  });

  it('opens the first contributing completed copy and recomputes on deletion', () => {
    const base = { name: 'Same', address: 'Chicago', done: true };
    const d = data([
      { ...base, list: 'food' },
      { ...base, list: 'food', value: 'French', done: false },
      { ...base, list: 'food2', value: 'Japanese' },
      { ...base, list: 'food', value: 'Italian' },
    ]);
    const category = () => computeWorld(d).cuisines;
    expect(category().completedCountries).toEqual(['Japan']);
    expect(category().countries.get('Japan')?.completed[0].path).toBe('/my-lists/food2?item=i2');
    d.items.splice(2, 1);
    expect(category().completedCountries).toEqual(['Italy']);
    expect(category().countries.get('Italy')?.completed[0].path).toBe('/my-lists/food?item=i3');
    d.items.splice(2, 1);
    expect(category().completedCountries).toEqual([]);
  });

  it('one thing saved twice counts once; completed in one copy means it isn’t also "saved for later"', () => {
    const w = computeWorld(data([
      { list: 'food', name: 'Sushi Kaz', done: true, value: 'Japanese', address: 'Chicago, IL' },
      { list: 'food2', name: 'Sushi Kaz', done: false, value: 'Japanese', address: 'Chicago, IL' },
      { list: 'food', name: 'Ramen Ya', done: false, value: 'Japanese' },
    ]));
    const japan = w.cuisines.countries.get('Japan')!;
    expect(japan.completed.map((e) => [e.name, e.copies])).toEqual([['Sushi Kaz', 2]]);
    expect(japan.saved.map((e) => e.name)).toEqual(['Ramen Ya']);
  });

  it('an Italian restaurant in Chicago is Italian cuisine, not a visit to Italy; a roaster is not an origin', () => {
    const w = computeWorld(data([
      { list: 'food', name: 'Trattoria', done: true, value: 'Italian', address: 'Chicago, IL' },
      { list: 'coffee', name: 'Yirgacheffe', done: true, value: 'Ethiopia', address: 'Roasted in Portland, Oregon, United States' },
    ]));
    expect(w.cuisines.completedCountries).toEqual(['Italy']);
    expect(w.travel.completedCountries).toEqual([]);
    expect(w.coffee.completedCountries).toEqual(['Ethiopia']);
    expect(highlightedA3(w.coffee)).toEqual(['ETH']);
  });

  it('unknown and ambiguous values never become countries; nothing is guessed from names', () => {
    const w = computeWorld(data([
      { list: 'travel', name: 'Tokyo trip', done: true }, // no Country
      { list: 'travel', name: 'Savannah', done: true, value: 'Georgia, USA' }, // the last part decides
      { list: 'travel', name: 'Atlantis', done: true, value: 'Atlantis' },
      { list: 'food', name: 'Fusion Lab', done: true, value: 'Asian fusion' },
      { list: 'coffee', name: 'House Blend', done: true, value: 'Ethiopia & Kenya' },
    ]));
    expect(w.travel.completedCountries).toEqual(['United States']);
    expect([w.travel.missing, w.travel.unclear]).toEqual([1, 1]);
    expect(w.cuisines.completedCountries).toEqual([]);
    expect(w.cuisines.unclear).toBe(1);
    expect(w.coffee.completedCountries).toEqual([]);
  });

  it('item details missing on the backend: unavailable, never zero', () => {
    const w = computeWorld({ ...data([{ list: 'travel', name: 'Kyoto', done: true, value: 'Japan' }]), values: null });
    expect(w.travel.available).toBe(false);
    expect(w.travel.completedCountries).toEqual([]);
  });

  it('entries open the saved item in its list (the same link Surprise Me uses)', () => {
    const w = computeWorld(data([{ list: 'travel', name: 'Kyoto', done: true, value: 'Japan' }]));
    expect(w.travel.countries.get('Japan')!.completed[0].path).toBe('/my-lists/travel?item=i0');
  });

  it('the adapter reads only what it is given: no network, no location, no Apple Maps data', () => {
    const src = readFileSync('src/lib/globe/world.ts', 'utf8') + readFileSync('src/components/globe/MyWorld.tsx', 'utf8') + readFileSync('src/components/globe/GlobeRenderer.ts', 'utf8');
    expect(src).not.toMatch(/supabase|geolocation|appleMaps|mapkit|navigator\.geolocation/i);
  });
});

describe('highlight colour', () => {
  it('six swatches, Terracotta by default, every swatch distinguishable from the land', () => {
    expect(HIGHLIGHT_SWATCHES.map((s) => s.label)).toEqual(['Terracotta', 'Forest green', 'Golden ochre', 'Muted blue', 'Rose', 'Lavender']);
    expect(DEFAULT_HIGHLIGHT).toBe('#C77549');
    for (const s of HIGHLIGHT_SWATCHES) expect(contrast(s.hex, LAND_HEX), s.label).toBeGreaterThan(1.6);
  });
  it('a custom colour too close to the land is darkened until it stands out', () => {
    const v = usableHighlight('#F0E8D8');
    expect(contrast(v, LAND_HEX)).toBeGreaterThanOrEqual(1.6);
    expect(usableHighlight('not a colour')).toBe(DEFAULT_HIGHLIGHT);
  });
});

// ---- the section ----------------------------------------------------------------------------------------

const world = () => computeWorld(syntheticWorldData('substantial'));
const mount = (props: Partial<Parameters<typeof MyWorld>[0]> = {}) => render(<MemoryRouter><MyWorld world={world()} account="me" {...props} /></MemoryRouter>);
const tab = (id: string) => { const t = screen.getByTestId(`world-tab-${id}`); fireEvent.mouseDown(t); fireEvent.click(t); };

describe('My World section', () => {
  it('switching category changes the count and highlights, without recreating the globe', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    const w = world();
    expect(screen.getByTestId('world-count').textContent).toBe(String(w.travel.completedCountries.length));
    expect(last().highlights).toEqual(highlightedA3(w.travel));
    tab('cuisines');
    expect(screen.getByTestId('world-count').textContent).toBe(String(w.cuisines.completedCountries.length));
    expect(screen.getByText('cuisines explored')).toBeTruthy();
    expect(last().highlights).toEqual(highlightedA3(w.cuisines));
    tab('coffee');
    expect(screen.getByText('coffee origins explored')).toBeTruthy();
    expect(last().highlights).toEqual(highlightedA3(w.coffee));
    expect([g.mounts, g.unmounts]).toEqual([1, 0]);
    expect(g.reset).not.toHaveBeenCalled();
    expect(g.flyTo).not.toHaveBeenCalled();
  });

  it('colour: immediate, saved on this device, reset to default - and never a remount', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    const counts = screen.getByTestId('world-count').textContent;
    fireEvent.click(screen.getByLabelText('Globe appearance'));
    const sheet = await screen.findByTestId('color-sheet');
    fireEvent.click(within(sheet).getByTestId('swatch-forest'));
    expect(last().color).toBe('#3F7A55');
    expect(within(sheet).getByTestId('swatch-forest').getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem(HIGHLIGHT_KEY)).toBe('#3F7A55');
    fireEvent.change(within(sheet).getByLabelText('Custom colour'), { target: { value: '#123abc' } });
    expect(last().color).toBe('#123ABC');
    fireEvent.click(within(sheet).getByTestId('color-reset'));
    expect(last().color).toBe(DEFAULT_HIGHLIGHT);
    expect(localStorage.getItem(HIGHLIGHT_KEY)).toBeNull();
    expect(screen.getByTestId('world-count').textContent).toBe(counts); // appearance only
    expect([g.mounts, g.unmounts]).toEqual([1, 0]);
  });

  it('the colour persists across visits', async () => {
    localStorage.setItem(HIGHLIGHT_KEY, '#8A79B8');
    mount();
    await screen.findByTestId('fake-globe');
    expect(last().color).toBe('#8A79B8');
  });

  it('tapping a country opens its details (completed, saved, links) and keeps the camera where it is', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    act(() => g.onSelect!(meta('ITA')));
    const sheet = await screen.findByTestId('country-sheet');
    expect(within(sheet).getByText('Italy')).toBeTruthy();
    expect(within(sheet).getByTestId('country-done').textContent).toBe('4 visited destinations');
    expect(within(sheet).getByTestId('country-saved').textContent).toBe('2 destinations saved for later');
    const links = within(sheet).getAllByTestId('world-entry');
    expect(links.map((a) => a.textContent?.replace(/Visited|Planned/, '').trim())).toEqual(['Amalfi Coast', 'Florence', 'Rome', 'Venice', 'Lake Como', 'Sicily']);
    expect(links[0].getAttribute('href')).toMatch(/^\/my-lists\/syn-travel\?item=syn-\d+$/);
    expect(last().selected).toBe('ITA');
    expect(g.flyTo).not.toHaveBeenCalled(); // a tap selects where it is; the camera doesn't jump
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    act(() => g.onSelect!(null)); // tapping the sea closes the details
    expect(screen.queryByTestId('country-sheet')).toBeNull();
    expect(g.reset).not.toHaveBeenCalled();
    expect([g.mounts, g.unmounts]).toEqual([1, 0]);
  });

  it('search finds very small countries and flies to them', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    fireEvent.click(screen.getByLabelText('Find a country'));
    const list = await screen.findByTestId('country-list-sheet');
    fireEvent.change(within(list).getByTestId('country-search'), { target: { value: 'holy see' } });
    const rows = within(list).getAllByTestId('country-row');
    expect(rows[0].textContent).toContain('Vatican City');
    fireEvent.click(rows[0]);
    expect(g.flyTo).toHaveBeenCalledWith('VAT');
    const sheet = await screen.findByTestId('country-sheet');
    expect(within(sheet).getByTestId('country-done').textContent).toBe('1 visited destination');
  });

  it('without a search the list starts with the person’s own countries', async () => {
    mount();
    fireEvent.click(screen.getByLabelText('Find a country'));
    const list = await screen.findByTestId('country-list-sheet');
    const first = within(list).getAllByTestId('country-row').slice(0, 3).map((r) => r.getAttribute('data-a3'));
    const mine = new Set([...world().travel.countries.values()].map((c) => c.a3));
    for (const a3 of first) expect(mine.has(a3!)).toBe(true);
  });

  it('a territory Afiyeat doesn’t count says so (nothing invented)', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    act(() => g.onSelect!(meta('GRL')));
    const sheet = await screen.findByTestId('country-sheet');
    expect(within(sheet).getByText(/isn’t one of the countries Afiyeat counts/)).toBeTruthy();
  });

  it('without WebGL: the same numbers and every country’s details as a list', async () => {
    mount({ forceFallback: true });
    expect(screen.getByTestId('globe-fallback')).toBeTruthy();
    const rows = screen.getAllByTestId('fallback-row');
    expect(rows.length).toBe(world().travel.countries.size);
    fireEvent.click(rows.find((r) => r.textContent?.startsWith('Italy'))!);
    expect((await screen.findByTestId('country-sheet')).textContent).toContain('4 visited destinations');
  });

  it('empty and unavailable states', () => {
    render(<MemoryRouter><MyWorld world={computeWorld(syntheticWorldData('empty'))} account="me" /></MemoryRouter>);
    expect(screen.getByTestId('world-count').textContent).toBe('0');
    expect(screen.getByText(/Mark Travel places as Visited/)).toBeTruthy();
  });

  it('expanded view: full screen, Escape returns, same globe', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    fireEvent.click(screen.getByLabelText('Expand globe'));
    expect(screen.getByTestId('globe-stage').getAttribute('data-expanded')).toBe('true');
    expect(last().inline).toBe(false);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('globe-stage').getAttribute('data-expanded')).toBeNull();
    expect(last().inline).toBe(true);
    expect([g.mounts, g.unmounts]).toEqual([1, 0]);
  });
});

describe('CP22B: real data, quality and contrast', () => {
  it('My Restaurants without a Cuisine field: counted as unsupported, never as a cuisine or a zero', () => {
    const d = data([]);
    d.restaurants = [{ id: 'r1', name: 'Sushi', address: 'x', latitude: null, longitude: null, apple_place_id: 'a1', place_id: null, category: 'Restaurant', status: 'went_to' }];
    d.restaurantValues = null;
    const w = computeWorld(d);
    expect(w.cuisines.unsupported).toBe(1);
    expect(w.cuisines.completedCountries).toEqual([]);
    expect(computePassport(d).cuisines.unsupported).toBe(1);
  });

  it('saved for later is judged within its own category (as My Passport counts completions)', () => {
    const w = computeWorld(data([{ list: 'food', name: 'Ramen Ya', done: false, value: 'Japanese' }, { list: 'food2', name: 'Ramen Ya', done: false, value: 'Japanese' }]));
    expect(w.cuisines.countries.get('Japan')!.saved.map((e) => [e.name, e.copies])).toEqual([['Ramen Ya', 2]]);
  });

  it('terrain detail: standard on phones and the iPhone app, high on computers; a choice is remembered', async () => {
    const { defaultQuality, setGlobeQuality, QUALITY_KEY } = await import('@/lib/globe/quality');
    const mm = vi.spyOn(window, 'matchMedia');
    mm.mockReturnValue({ matches: true } as MediaQueryList);
    expect(defaultQuality()).toBe('standard'); // touch-first
    mm.mockReturnValue({ matches: false } as MediaQueryList);
    vi.spyOn(window, 'screen', 'get').mockReturnValue({ width: 1440, height: 900 } as Screen);
    expect(defaultQuality()).toBe('high');
    setGlobeQuality('standard');
    expect(localStorage.getItem(QUALITY_KEY)).toBe('standard');
    setGlobeQuality(null);
    expect(localStorage.getItem(QUALITY_KEY)).toBeNull();
  });

  it('custom colours that would vanish against the land are darkened until they stand out', () => {
    for (const hex of ['#FFFFFF', '#E9DDC2', '#F5F0E6', '#FFFF00', '#C77549', '#000000', '#2C5A55']) {
      expect(contrast(usableHighlight(hex), LAND_HEX), hex).toBeGreaterThanOrEqual(1.6);
    }
  });

  it('terrain detail is chosen in Globe appearance, saved, and passed to the same globe', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    fireEvent.click(screen.getByLabelText('Globe appearance'));
    const sheet = await screen.findByTestId('color-sheet');
    fireEvent.click(within(sheet).getByTestId('quality-high'));
    expect(last().quality).toBe('high');
    expect(localStorage.getItem('afiyeat-globe-quality')).toBe('high');
    fireEvent.click(within(sheet).getByTestId('quality-standard'));
    expect(last().quality).toBe('standard');
    fireEvent.click(within(sheet).getByTestId('quality-auto'));
    expect(localStorage.getItem('afiyeat-globe-quality')).toBeNull();
    expect([g.mounts, g.unmounts]).toEqual([1, 0]);
  });

  it('a start that fell back to standard keeps the section on standard until High is chosen again', async () => {
    localStorage.setItem('afiyeat-globe-quality', 'high');
    mount();
    await screen.findByTestId('fake-globe');
    expect(last().quality).toBe('high');
    act(() => (last().onQuality as (q: string) => void)('standard'));
    expect(last().quality).toBe('standard');
    fireEvent.click(screen.getByLabelText('Globe appearance'));
    fireEvent.click(within(await screen.findByTestId('color-sheet')).getByTestId('quality-high'));
    expect(last().quality).toBe('high');
  });
});

describe('release boundaries', () => {
  it('My Passport loads the real globe; the demo preview and its synthetic data are stubbed out of other builds', () => {
    const passport = readFileSync('src/pages/MyPassport.tsx', 'utf8');
    expect(passport).toMatch(/const MyWorld = lazy\(\(\) => import\('@\/components\/globe\/MyWorld'\)\)/);
    const vite = readFileSync('vite.config.ts', 'utf8');
    expect(vite).toMatch(/globePreview\\\/MyWorldPreview\$\/, replacement: .*MyWorldPreview\.stub\.tsx/);
    // Real builds use the no-op hooks; only the demo build swaps in the synthetic data sets.
    expect(vite).toMatch(/mode === "demo"[\s\S]*lib\\\/globe\\\/previewHooks\$\/, replacement: .*achievementOverride\.ts/);
    const importers = (dir: string) => readFileSync(dir, 'utf8');
    expect(importers('src/hooks/useAchievements.ts')).toMatch(/import\.meta\.env\.VITE_DEMO === '1' && globePreviewData\(\)/);
    expect(importers('src/lib/globe/previewHooks.ts')).toMatch(/return null;[\s\S]*return undefined;[\s\S]*return false;/);
  });
});
