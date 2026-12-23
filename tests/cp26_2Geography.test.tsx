/**
 * CP26.2: geography for every applicable preset, chosen with the searchable, scrollable place selector, and
 * a globe that shows one preset, all presets or several together - places visited and origins kept apart.
 */
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { forwardRef, useEffect, useImperativeHandle } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '@/lib/geo/catalog';
import { GEO_FIELD_BY_KEY, GEO_FIELD_KIND, resolvePlace, suggestPlace } from '@/lib/geo/classify';
import { combineGeoViews, computeGeoWorld, GEO_CATEGORIES, geoCategoryDef, placeAt } from '@/lib/globe/geoWorld';
import { fieldsForPreset, mergePresetFields, PRESET_FIELDS, visibleFields } from '@/lib/presetFields';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { computePassport } from '@/lib/achievements/passport';
import { computeWorld } from '@/lib/globe/world';
import { originColorFor, HIGHLIGHT_SWATCHES } from '@/lib/globe/highlightColor';
import { syntheticWorldData } from '@/demo/globePreview/syntheticWorld';

const cat = buildCatalog(admin1 as unknown as Admin1Data);

const g = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>> }));
vi.mock('@/components/globe/GlobeCanvas', () => {
  const Fake = forwardRef<unknown, Record<string, unknown>>(function Fake(props, ref) {
    useImperativeHandle(ref, () => ({ flyTo: vi.fn(), flyToPoint: vi.fn(), reset: vi.fn(), goTo: vi.fn(), zoomBy: vi.fn(), stats: () => null, view: () => null, loseContext: () => false }));
    useEffect(() => { (props.onStatus as (s: string) => void)('ready'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    g.props.push(props);
    return <div data-testid="fake-globe" />;
  });
  return { default: Fake, GlobeCanvas: Fake };
});
vi.mock('@/hooks/useGeoCatalog', () => ({ useGeoCatalog: () => cat, useGeoSuggestion: () => null }));

import { MyWorld } from '@/components/globe/MyWorld';
import { DetailsFields } from '@/components/lists/v2/DetailsFields';

beforeEach(() => { g.props = []; localStorage.clear(); });
const last = () => g.props[g.props.length - 1];

// ------------------------------------------------------------------------------------------- fixtures
type ListKey = 'travel' | 'food' | 'beans' | 'wine' | 'beer' | 'drinks';
const L: Record<ListKey, [string, string, string]> = {
  travel: ['🌍', 'Planned', 'Visited'], food: ['🍽️', 'Want to Go', 'Been'], beans: ['🫘', 'Want to Try', 'Tried'],
  wine: ['🍷', 'Want to Try', 'Tried'], beer: ['🍺', 'Want to Try', 'Tried'], drinks: ['🍸', 'Want to Try', 'Tried'],
};
function data(rows: Array<{ list: ListKey; name: string; done: boolean; values?: Record<string, string> }>): AchievementData {
  const lists = Object.entries(L).map(([id, [icon]]) => ({ id, icon, name: `My ${id}` }));
  const statuses = Object.entries(L).flatMap(([id, [, a, b]]) => [{ id: `${id}-0`, list_id: id, name: a }, { id: `${id}-1`, list_id: id, name: b }]);
  const values: Record<string, Record<string, string>> = {};
  const items = rows.map((r, i) => {
    const id = `i${i}`;
    if (r.values) values[id] = r.values;
    return { id, list_id: r.list, name: r.name, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: `${r.list}-${r.done ? 1 : 0}` };
  });
  return { restaurants: [], lists, statuses, items, values, restaurantValues: {} };
}

const sample = data([
  { list: 'travel', name: 'Kyoto trip', done: true, values: { c_country: 'Japan' } },
  { list: 'travel', name: 'Napa weekend', done: true, values: { c_country: 'California, United States' } },
  { list: 'food', name: 'Sushi place', done: true, values: { c_cuisine: 'Japanese' } },
  { list: 'food', name: 'Trattoria', done: true, values: { c_cuisine: 'Tuscany, Italy' } },
  { list: 'beans', name: 'Yirgacheffe', done: true, values: { c_origin: 'Ethiopia' } },
  { list: 'wine', name: 'Chianti Classico', done: true, values: { c_region: 'Tuscany, Italy' } },
  { list: 'beer', name: 'Weissbier', done: true, values: { c_made_in: 'Bavaria, Germany' } },
  { list: 'beer', name: 'Belgian Tripel', done: true, values: { c_beer_style: 'Belgian' } }, // a style, not an origin
  { list: 'beer', name: 'Saved stout', done: false, values: { c_made_in: 'Ireland' } },
  { list: 'drinks', name: 'Bourbon', done: true, values: { c_made_in: 'Kentucky, United States' } },
  { list: 'drinks', name: 'Rioja red', done: true, values: { c_region: 'Rioja' } },
]);

// --------------------------------------------------------------------------------------- the fields
describe('every applicable preset has a geographic field, chosen with the place selector', () => {
  it('Travel (where you went); Restaurants, Coffee Beans, Wines, Beers and Drinks (where it comes from)', () => {
    const geoKeys = (preset: string) => fieldsForPreset(preset).map((f) => f.key).filter((k) => GEO_FIELD_BY_KEY[k]);
    expect(geoKeys('travel')).toEqual(['c_country']);
    expect(geoKeys('restaurants')).toEqual(['c_cuisine']);
    expect(geoKeys('coffee_beans')).toEqual(['c_origin']);
    expect(geoKeys('wines')).toEqual(['c_region']);
    expect(geoKeys('beers')).toEqual(['c_made_in']);
    expect(geoKeys('drinks')).toEqual(['c_region', 'c_made_in']);
    for (const p of ['movies', 'shows', 'books', 'concerts', 'coffee_shops', 'stores']) expect(geoKeys(p)).toEqual([]);
    expect(GEO_FIELD_KIND[GEO_FIELD_BY_KEY.c_country]).toBe('visit');
    for (const k of ['c_cuisine', 'c_origin', 'c_region', 'c_made_in']) expect(GEO_FIELD_KIND[GEO_FIELD_BY_KEY[k]]).toBe('origin');
  });

  it('Drinks offers Origin for beers and spirits, Region for wine; existing lists only gain the new field', () => {
    const drinks = fieldsForPreset('drinks');
    expect(visibleFields(drinks, 'drinks', ['Beer']).map((f) => f.key)).toContain('c_made_in');
    expect(visibleFields(drinks, 'drinks', ['Spirits']).map((f) => f.key)).toContain('c_made_in');
    expect(visibleFields(drinks, 'drinks', ['Wine']).map((f) => f.key)).not.toContain('c_made_in');
    expect(visibleFields(drinks, 'drinks', ['Wine']).map((f) => f.key)).toContain('c_region');
    const before = fieldsForPreset('beers').filter((f) => f.key !== 'c_made_in').map((f) => ({ ...f, label: `Mine ${f.label}` }));
    const merged = mergePresetFields(before, 'beers', []);
    expect(merged.slice(0, before.length)).toEqual(before); // nothing existing renamed, retyped or removed
    expect(merged.slice(before.length).map((f) => f.key)).toEqual(['c_made_in']);
    expect(PRESET_FIELDS.drinks.length).toBeLessThanOrEqual(30); // the database's limit
  });

  it('origins read countries, states, provinces and regions, never beer styles; nothing is suggested for them', () => {
    expect(resolvePlace(cat, 'Bavaria, Germany', 'product')?.kind).toBe('subdivision');
    expect(resolvePlace(cat, 'Bavaria, Germany', 'product')?.country).toBe('Germany');
    expect(resolvePlace(cat, 'Kentucky, United States', 'product')?.label).toBe('Kentucky, United States');
    expect(resolvePlace(cat, 'Ireland', 'product')?.kind).toBe('country');
    expect(resolvePlace(cat, 'Belgian Tripel', 'product')).toBeNull();
    expect(resolvePlace(cat, 'Czech Pilsner', 'product')).toBeNull();
    expect(suggestPlace(cat, { preset: 'beers', name: 'Belgian Tripel', values: {} })).toBeNull();
  });

  it('the item form shows the selector for a beer’s Origin; search finds states and provinces; browsing scrolls a country’s subdivisions', async () => {
    let value: string | undefined;
    const fields = visibleFields(fieldsForPreset('beers'), 'beers', []);
    render(<DetailsFields fields={fields} values={{}} onChange={(k, v) => { if (k === 'c_made_in') value = v as string; }} geoContext={{ preset: 'beers', name: 'Weissbier' }} />);
    fireEvent.click(screen.getByRole('button', { name: /More details/ }));
    const field = await screen.findByTestId('geo-product');
    fireEvent.click(within(field).getByRole('button', { name: 'Choose origin' }));
    const picker = await screen.findByTestId('geo-picker');
    expect(picker.textContent).toMatch(/Where it was made or brewed/);
    fireEvent.change(within(picker).getAllByRole('textbox')[0], { target: { value: 'Bavaria' } });
    const option = await within(picker).findByText('Bavaria');
    fireEvent.click(option.closest('button')!);
    expect(value).toBe('Bavaria, Germany');
  });
});

// ----------------------------------------------------------------------------------------- the globe
describe('the globe connects every preset’s chosen places', () => {
  const geo = computeGeoWorld(sample, cat);

  it('Beers and Drinks are their own origins; Drinks reads Region, then Origin; saved isn’t completed', () => {
    expect(GEO_CATEGORIES.map((c) => [c.id, c.kind])).toEqual([
      ['travel', 'visit'], ['cuisines', 'origin'], ['coffee', 'origin'], ['wines', 'origin'], ['beers', 'origin'], ['drinks', 'origin'],
    ]);
    expect(geo.beers.all.completed.map((p) => p.label)).toEqual(['Bavaria, Germany']);
    expect(geo.beers.all.countryNames).toEqual(['Germany']);
    expect(geo.beers.all.missing).toBe(1); // the Belgian-style beer has no origin: never guessed from its style
    expect(geo.beers.all.places.get(resolvePlace(cat, 'Ireland', 'product')!.id)?.completed).toEqual([]);
    expect(geo.drinks.all.completed.map((p) => p.label).sort()).toEqual(['Kentucky, United States', 'Rioja, Spain']);
    expect(geo.beers.all.countries).toEqual([]); // a region shades only itself
    expect(geo.beers.all.admin).toEqual(expect.arrayContaining(cat.byLabel.get('bavaria, germany')?.admin ?? resolvePlace(cat, 'Bavaria, Germany', 'product')!.admin));
  });

  it('badges, Passport totals and the existing presets’ maps are unchanged', () => {
    const withoutNew = data(sample.items.filter((i) => i.list_id !== 'beer' && i.list_id !== 'drinks').map((i) => ({
      list: i.list_id as ListKey, name: i.name, done: i.status_id.endsWith('-1'), values: sample.values![i.id] as Record<string, string>,
    })));
    const geoBadges = ['around_the_world', 'globetrotter', 'bean_explorer'];
    const counts = (d: AchievementData) => computeAchievements(d).badges.filter((b) => geoBadges.includes(b.badge.id)).map((b) => [b.badge.id, b.count]);
    expect(counts(sample)).toEqual(counts(withoutNew));
    const passport = (d: AchievementData) => { const p = computePassport(d); return [p.countriesVisited, p.cuisines, p.coffeeOrigins]; };
    expect(passport(sample)).toEqual(passport(withoutNew));
    const before = computeGeoWorld(withoutNew, cat);
    for (const id of ['travel', 'cuisines', 'coffee', 'wines'] as const) {
      expect(geo[id].all.count).toBe(before[id].all.count);
      expect(geo[id].all.countries).toEqual(before[id].all.countries);
      expect(geo[id].all.admin).toEqual(before[id].all.admin);
    }
  });

  it('combining keeps places visited and origins apart, and never adds counts together', () => {
    const c = combineGeoViews(['travel', 'cuisines'].map((id) => ({ def: geoCategoryDef(id as 'travel'), view: geo[id as 'travel'].all })));
    expect(c.parts.map((p) => [p.def.id, p.view.count])).toEqual([['travel', geo.travel.all.count], ['cuisines', geo.cuisines.all.count]]);
    expect(c.visit.countries).toEqual(['JPN']); // Japan visited
    expect(c.origin.countries).toEqual(['JPN']); // and Japanese food: an origin, a separate layer
    expect(c.visit.admin).toEqual(expect.arrayContaining(resolvePlace(cat, 'California, United States', 'travel')!.admin));
    expect(c.origin.admin).toEqual(expect.arrayContaining(resolvePlace(cat, 'Tuscany, Italy', 'cuisine')!.admin));
    const japan = c.places.get('country:JPN')!;
    expect(japan.parts.map((p) => [p.def.id, p.completed.length])).toEqual([['travel', 1], ['cuisines', 1]]);
    expect(placeAt(c, 'JPN', 0)?.place.id).toBe('country:JPN');
    // All presets.
    const all = combineGeoViews(GEO_CATEGORIES.map((def) => ({ def, view: geo[def.id].all })));
    expect(all.parts).toHaveLength(6);
    const tuscany = all.places.get(resolvePlace(cat, 'Tuscany, Italy', 'wine')!.id)!;
    expect(tuscany.parts.map((p) => p.def.id)).toEqual(['cuisines', 'wines']);
  });

  it('the origin colour is a different swatch from the highlight', () => {
    for (const s of HIGHLIGHT_SWATCHES) expect(originColorFor(s.hex)).not.toBe(s.hex);
  });
});

describe('My World: one preset, all presets, or several', () => {
  const world = computeWorld(sample);
  const geo = computeGeoWorld(sample, cat);
  const mount = () => render(<MemoryRouter><MyWorld world={world} geo={geo} account="me" /></MemoryRouter>);

  it('a tap shows one preset exactly as before; All shows every preset, each counted on its own, visits and origins apart', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    expect(screen.getByTestId('world-tab-travel').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('world-count').textContent).toBe(String(geo.travel.all.count));
    expect(last().origin).toBeNull();
    fireEvent.click(screen.getByTestId('world-tab-beers'));
    expect(screen.getByTestId('world-count').textContent).toBe('1');
    expect(last().regionHighlights).toEqual(geo.beers.all.admin);

    fireEvent.click(screen.getByTestId('world-tab-all'));
    const summary = await screen.findByTestId('world-combined');
    expect(screen.queryByTestId('world-count')).toBeNull(); // no single summed number
    for (const c of GEO_CATEGORIES) expect(within(summary).getByTestId(`world-count-${c.id}`).textContent).toContain(c.label);
    expect(within(summary).getByText('Where you’ve been')).toBeTruthy();
    expect(within(summary).getByText('Where things come from')).toBeTruthy();
    // Two layers in two colours: Japan visited (highlight colour) and Japanese food (origin colour).
    const p = last();
    expect(p.highlights).toEqual(['JPN']);
    expect((p.origin as { countries: string[]; color: string }).countries).toContain('JPN');
    expect((p.origin as { color: string }).color).not.toBe(p.color);
  });

  it('Choose several shows any combination; origins alone stay in the one highlight colour', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    fireEvent.click(screen.getByTestId('world-choose'));
    const sheet = await screen.findByTestId('world-choose-sheet');
    fireEvent.click(within(sheet).getByTestId('world-choose-travel')); // untick Travel
    fireEvent.click(within(sheet).getByTestId('world-choose-wines'));
    fireEvent.click(within(sheet).getByTestId('world-choose-beers'));
    fireEvent.click(within(sheet).getByTestId('world-choose-apply'));
    const summary = await screen.findByTestId('world-combined');
    expect(within(summary).queryByTestId('world-count-travel')).toBeNull();
    expect(within(summary).getByTestId('world-count-wines')).toBeTruthy();
    expect(within(summary).getByTestId('world-count-beers')).toBeTruthy();
    await waitFor(() => expect(last().origin).toBeNull()); // one kind: one colour, as for a single preset
    expect(last().regionHighlights).toEqual(expect.arrayContaining([...geo.wines.all.admin, ...geo.beers.all.admin]));
    // Back to one preset with a tap.
    fireEvent.click(screen.getByTestId('world-tab-coffee'));
    expect(screen.getByTestId('world-count').textContent).toBe('1');
  });

  it('a place in a combined view lists each preset’s things there, visits and origins apart', async () => {
    mount();
    await screen.findByTestId('fake-globe');
    fireEvent.click(screen.getByTestId('world-tab-all'));
    await screen.findByTestId('world-combined');
    fireEvent.click(screen.getByRole('button', { name: 'All places' }));
    const list = await screen.findByTestId('country-list-sheet');
    const row = within(list).getAllByTestId('place-row').find((r) => r.getAttribute('data-id') === 'country:JPN')!;
    act(() => { fireEvent.click(row); });
    const sheet = await screen.findByTestId('country-sheet');
    expect(within(sheet).getByTestId('place-part-travel').textContent).toMatch(/1 visited destination/);
    expect(within(sheet).getByTestId('place-part-cuisines').textContent).toMatch(/1 restaurant tried/);
    expect(within(sheet).getByRole('region', { name: 'Where you’ve been' })).toBeTruthy();
    expect(within(sheet).getByRole('region', { name: 'Where things come from' })).toBeTruthy();
  });
});

// The fixture file the demo globe uses still builds (shared with CP26 tests).
it('the demo world data still loads', () => {
  expect(computeGeoWorld(syntheticWorldData('regional'), cat).beers.available).toBe(true);
  expect(readFileSync('src/components/globe/assets/countries.json', 'utf8').length).toBeGreaterThan(0);
});
