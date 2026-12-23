/**
 * CP4: universal quick save. The sheet decides the preset from reliable data, offers the fitting lists
 * (or "Create <Preset> & Save"), saves into the wishlist status by the list's own status ids, survives
 * partial failures without making a second list, and confirms with View list / Undo. Saving goes through
 * the existing helpers (mocked here) - the sheet adds no saving system of its own.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomList } from '@/components/lists/CreateListDialog';

const h = vi.hoisted(() => ({
  dests: { custom: [] as unknown[], shared: [] as unknown[] },
  statuses: {} as Record<string, { id: string; name: string }[]>,
  recent: [] as string[],
  remembered: [] as string[],
  saveRestaurant: vi.fn(),
  saveCustom: vi.fn(),
  saveShared: vi.fn(),
  create: vi.fn(),
  lists: {} as Record<string, unknown>,
  deletes: [] as unknown[][],
  toasts: [] as { kind: string; msg: string; opts?: { action?: { label?: string; onClick: () => void }; cancel?: { label?: string; onClick: () => Promise<void> | void } } }[],
  geoTarget: null as unknown,
  applyGeo: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, loading: false }) }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => {
  const t = (kind: string) => (msg: string, opts?: unknown) => { h.toasts.push({ kind, msg, opts: opts as never }); };
  return { toast: Object.assign(t('info'), { success: t('success'), error: t('error'), warning: t('warning') }) };
});
vi.mock('@/lib/addDestinations', async (orig) => ({
  ...(await orig<typeof import('@/lib/addDestinations')>()),
  fetchAddDestinations: async () => h.dests,
  fetchListStatuses: async (id: string) => h.statuses[id] ?? [],
  readRecentDestinations: () => h.recent,
  rememberDestination: (k: string) => { h.remembered.push(k); },
}));
vi.mock('@/lib/listItemSave', () => ({ saveRestaurant: h.saveRestaurant, saveCustomListItem: h.saveCustom, saveSharedListItem: h.saveShared }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: h.create }));
// CP26.2: where a saved item's place would go (null for most tests: no offer), and the guarded write.
vi.mock('@/lib/geo/applyGeo', async (orig) => ({
  ...(await orig<typeof import('@/lib/geo/applyGeo')>()),
  geoTargetFor: async () => h.geoTarget,
  applyGeo: h.applyGeo,
}));
vi.mock('@/hooks/useGeoCatalog', async () => {
  const { buildCatalog } = await import('@/lib/geo/catalog');
  const admin1 = (await import('@/components/globe/assets/admin1.json')).default;
  const cat = buildCatalog(admin1 as never);
  return { useGeoCatalog: () => cat, useGeoSuggestion: () => null };
});
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (_c: string, id: string) => ({ eq: () => ({ single: async () => ({ data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') }) }) }),
      }),
      delete: () => ({
        eq: (c1: string, v1: string) => ({ eq: async (c2: string, v2: string) => { h.deletes.push([table, c1, v1, c2, v2]); return { error: null }; } }),
      }),
    }),
  },
}));

import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import { DiscoverableListView } from '@/components/lists/DiscoverableListView';
import { SaveItemButton } from '@/components/lists/SaveItemButton';
import {
  compatibleDestinations, defaultStatusId, presetByKey, presetForItem, savedKeysFor, type QuickSaveItem,
} from '@/lib/quickSave';
import { RESTAURANTS_DESTINATION, type AddDestination } from '@/lib/addDestinations';
import { exploreKeys } from '@/lib/discovery';

const list = (id: string, name: string, icon: string, over: Partial<CustomList> = {}): CustomList => ({
  id, name, icon, color: '#000', show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10',
  show_notes: true, show_photos: true, status_todo_label: '', status_done_label: '', ...over,
});
const custom = (l: CustomList): AddDestination => ({ kind: 'custom', key: `custom:${l.id}`, label: l.name, icon: l.icon, list: l });
const place = (over: Partial<QuickSaveItem> = {}): QuickSaveItem => ({
  name: 'Osteria Lumen', appleId: 'R1', address: '402 N Wells St', latitude: 41.9, longitude: -87.63, category: 'Restaurant', presetKey: null, ...over,
});

let client: QueryClient;
function renderSheet(item: QuickSaveItem | null, props: Partial<React.ComponentProps<typeof QuickSaveSheet>> = {}) {
  const onClose = vi.fn();
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <QuickSaveSheet item={item} onClose={onClose} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.dests = { custom: [], shared: [] };
  h.statuses = {};
  h.recent = [];
  h.remembered = [];
  h.lists = {};
  h.deletes = [];
  h.toasts = [];
  h.geoTarget = null;
  h.applyGeo.mockReset();
  h.applyGeo.mockResolvedValue(true);
  h.saveRestaurant.mockResolvedValue({ status: 'saved', id: 'rest-1', photos: { uploaded: 0, failed: 0 } });
  h.saveCustom.mockResolvedValue({ status: 'saved', id: 'item-1', photos: { uploaded: 0, failed: 0 } });
  h.saveShared.mockResolvedValue({ status: 'saved', id: 'shared-1', photos: { uploaded: 0, failed: 0 } });
});

describe('which preset an item belongs to', () => {
  it('comes from reliable data: the source preset, the chip, or the Apple category - never the name', () => {
    expect(presetForItem({ presetKey: null, category: 'Restaurant' })).toBe('restaurants');
    expect(presetForItem({ presetKey: null, category: 'Cafe' })).toBe('coffee_shops');
    expect(presetForItem({ presetKey: null, category: 'Store' })).toBe('stores');
    // CP5: a sight fits Travel and Things to Do; without a chip it's a thing to do, on Travel it's Travel.
    expect(presetForItem({ presetKey: null, category: 'Museum' })).toBe('things_to_do');
    expect(presetForItem({ presetKey: null, category: 'Landmark' })).toBe('things_to_do');
    expect(presetForItem({ presetKey: null, category: 'Museum' }, 'travel')).toBe('travel');
    expect(presetForItem({ presetKey: 'movies', category: null })).toBe('movies');
    expect(presetForItem({ presetKey: null, category: null }, 'wines')).toBe('wines');
    // All Places doesn't decide; the category does.
    expect(presetForItem({ presetKey: null, category: 'Cafe' }, 'all')).toBe('coffee_shops');
    // No category, no source: ask (a name like "Blue Bottle Coffee" is never used).
    expect(presetForItem({ presetKey: null, category: null })).toBeNull();
    expect(presetForItem({ presetKey: null, category: 'Hospital' })).toBeNull();
  });
});

describe('compatible lists', () => {
  const mine = list('a', 'Chicago Restaurants', '🍽️');
  const date = list('b', 'Date Night Restaurants', '🍽️');
  const legacy = list('c', 'Things to try', '📋');
  const cafes = list('d', 'Coffee Shops', '☕');
  const all = { custom: [custom(mine), custom(date), custom(legacy), custom(cafes)], shared: [] };

  it('restaurants always include My Restaurants (so no second Restaurants list is needed), recent first', () => {
    expect(compatibleDestinations(all, 'restaurants', []).map((d) => d.label)).toEqual(['My Restaurants', 'Chicago Restaurants', 'Date Night Restaurants']);
    expect(compatibleDestinations(all, 'restaurants', ['custom:b', 'restaurants']).map((d) => d.label)).toEqual(['Date Night Restaurants', 'My Restaurants', 'Chicago Restaurants']);
  });

  it('match by the list\'s preset only; an older 📋 list is never guessed', () => {
    expect(compatibleDestinations(all, 'coffee_shops', []).map((d) => d.label)).toEqual(['Coffee Shops']);
    expect(compatibleDestinations(all, 'wines', [])).toEqual([]);
    expect(compatibleDestinations(all, 'travel', []).some((d) => d.label === 'Things to try')).toBe(false);
  });
});

describe('default status', () => {
  const restaurants = presetByKey('restaurants');
  it('uses the list\'s own id for the preset\'s first status', () => {
    expect(defaultStatusId([{ id: 's2', name: 'Been' }, { id: 's1', name: 'Want to Go' }], restaurants)).toBe('s1');
  });
  it('respects a customised wishlist status', () => {
    expect(defaultStatusId([{ id: 'x', name: 'Been' }, { id: 'y', name: 'Someday' }], restaurants)).toBe('y');
    expect(defaultStatusId([{ id: 'x', name: 'Visited' }, { id: 'y', name: 'Want to Visit' }], null)).toBe('y');
  });
  it('never picks a done status on its own', () => {
    expect(defaultStatusId([{ id: 'x', name: 'Been' }, { id: 'y', name: 'Loved it' }], restaurants)).toBeNull();
  });
});

describe('saving with lists that fit', () => {
  it('one compatible list is the default: one tap saves to My Restaurants as To Go, confirms and stays put', async () => {
    client.setQueryData(['explore-my-saved', 'me'], []);
    const { onClose } = renderSheet(place());
    const only = await screen.findByRole('button', { name: 'Save to My Restaurants' });
    fireEvent.click(only);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveRestaurant).toHaveBeenCalledWith('me', expect.objectContaining({ name: 'Osteria Lumen', picked: { applePlaceId: 'R1', appleAddress: '402 N Wells St' } }), expect.objectContaining({ status: 'to_go', category: 'Restaurant' }));
    expect(h.remembered).toEqual(['restaurants']);
    const t = h.toasts.find((x) => x.kind === 'success')!;
    expect(t.msg).toBe('Saved to My Restaurants');
    expect(t.opts?.action).toMatchObject({ label: 'View list' });
    expect(t.opts?.cancel).toMatchObject({ label: 'Undo' });
    // Saved indicators update at once.
    expect(client.getQueryData(['explore-my-saved', 'me'])).toEqual([expect.objectContaining({ key: 'r:rest-1', appleId: 'R1', listName: 'My Restaurants' })]);
  });

  it('several compatible lists: recent first, and the chosen one gets its own "Want to Go" status id', async () => {
    const a = list('a', 'Chicago Restaurants', '🍽️');
    const b = list('b', 'Date Night Restaurants', '🍽️');
    h.dests = { custom: [custom(a), custom(b)], shared: [] };
    h.recent = ['custom:b'];
    h.statuses = { b: [{ id: 'b-been', name: 'Been' }, { id: 'b-want', name: 'Want to Go' }] };
    renderSheet(place());
    const section = await screen.findByRole('region', { name: 'Save to a list' });
    expect(within(section).getAllByRole('button').map((x) => x.getAttribute('aria-label'))).toEqual([
      'Save to Date Night Restaurants', 'Save to My Restaurants', 'Save to Chicago Restaurants',
    ]);
    fireEvent.click(within(section).getByRole('button', { name: 'Save to Date Night Restaurants' }));
    await waitFor(() => expect(h.saveCustom).toHaveBeenCalledWith('me', b, expect.objectContaining({ name: 'Osteria Lumen' }), { statusId: 'b-want', typeIds: [] }));
    expect(h.toasts.find((x) => x.kind === 'success')?.msg).toBe('Saved to Date Night Restaurants');
  });

  it('a list whose wishlist status was removed asks which status to use, and never marks it done itself', async () => {
    const a = list('a', 'Shops', '🛍️');
    h.dests = { custom: [custom(a)], shared: [] };
    h.statuses = { a: [{ id: 'v', name: 'Visited' }, { id: 'l', name: 'Loved it' }] };
    renderSheet(place({ name: 'Thread & Needle', category: 'Store' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Shops' }));
    const pick = await screen.findByRole('region', { name: 'Choose a status' });
    expect(h.saveCustom).not.toHaveBeenCalled();
    fireEvent.click(within(pick).getByRole('button', { name: 'Loved it' }));
    await waitFor(() => expect(h.saveCustom).toHaveBeenCalledWith('me', a, expect.anything(), { statusId: 'l', typeIds: [] }));
  });

  it('marks where it is already saved, and a duplicate found while saving is said plainly - not an error, not a success', async () => {
    const a = list('a', 'Chicago Restaurants', '🍽️');
    h.dests = { custom: [custom(a)], shared: [] };
    h.statuses = { a: [{ id: 'w', name: 'Want to Go' }] };
    h.saveCustom.mockResolvedValue({ status: 'duplicate' });
    renderSheet(place(), { savedKeys: ['restaurants'] });
    const saved = await screen.findByRole('button', { name: 'My Restaurants, already saved' });
    expect((saved as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save to Chicago Restaurants' }));
    expect(await screen.findByText('Already in Chicago Restaurants.')).toBeTruthy();
    expect(h.toasts.some((x) => x.kind === 'success')).toBe(false);
    expect(await screen.findByRole('button', { name: 'Chicago Restaurants, already saved' })).toBeTruthy();
  });

  it('rapid repeated taps save once', async () => {
    let resolve!: (v: unknown) => void;
    h.saveRestaurant.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderSheet(place());
    const btn = await screen.findByRole('button', { name: 'Save to My Restaurants' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => resolve({ status: 'saved', id: 'rest-1', photos: { uploaded: 0, failed: 0 } }));
    expect(h.saveRestaurant).toHaveBeenCalledTimes(1);
  });

  it('a failed save keeps the item and destination and can be retried', async () => {
    h.saveRestaurant.mockResolvedValueOnce({ status: 'error', error: new Error('offline') });
    const { onClose } = renderSheet(place());
    fireEvent.click(await screen.findByRole('button', { name: 'Save to My Restaurants' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't save to My Restaurants");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveRestaurant).toHaveBeenCalledTimes(2);
  });

  it('Undo removes only the item this save created, and the saved marker with it', async () => {
    client.setQueryData(['explore-my-saved', 'me'], []);
    renderSheet(place());
    fireEvent.click(await screen.findByRole('button', { name: 'Save to My Restaurants' }));
    await waitFor(() => expect(h.toasts.some((x) => x.kind === 'success')).toBe(true));
    await act(async () => { await h.toasts.find((x) => x.kind === 'success')!.opts!.cancel!.onClick(); });
    expect(h.deletes).toEqual([['restaurants', 'id', 'rest-1', 'user_id', 'me']]);
    expect(client.getQueryData(['explore-my-saved', 'me'])).toEqual([]);
    expect(h.toasts.at(-1)?.msg).toBe('Removed from My Restaurants');
  });

  it('can go to another list - including a two-person shared list, as a "to go"', async () => {
    h.dests = { custom: [], shared: [{ kind: 'shared', key: 'shared:s1', label: 'Date ideas', icon: '👥', listId: 's1', partnerName: 'Alex' }] };
    renderSheet(place());
    fireEvent.click(await screen.findByRole('button', { name: 'Another list' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to Date ideas' }));
    await waitFor(() => expect(h.saveShared).toHaveBeenCalledWith('me', 's1', expect.objectContaining({ name: 'Osteria Lumen' }), { status: 'to_go' }));
  });

  it('asks what it is when nothing reliable says so', async () => {
    h.lists.new = list('new', 'Travel', '🌍');
    renderSheet(place({ name: 'Some place', category: null, appleId: null }));
    const ask = await screen.findByRole('region', { name: 'Choose a list type' });
    expect(within(ask).queryByRole('button', { name: /Movies/ })).toBeNull(); // a place is offered place presets
    fireEvent.click(within(ask).getByRole('button', { name: /Travel/ }));
    expect(await screen.findByRole('button', { name: /Create Travel & Save/ })).toBeTruthy();
  });
});

describe('no compatible list', () => {
  const wine: QuickSaveItem = { name: 'Barolo Ravera', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'wines' };

  beforeEach(() => {
    h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
      h.lists[o.id] = list(o.id, name, '🍷', { show_location: false });
      h.statuses[o.id] = [{ id: `${o.id}-want`, name: 'Want to Try' }, { id: `${o.id}-tried`, name: 'Tried' }];
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
  });

  it('"Create Wines & Save" makes the list from the preset (renamable) and saves into "Want to Try", in one action', async () => {
    const { onClose } = renderSheet(wine);
    fireEvent.click(await screen.findByRole('button', { name: /Rename/ }));
    fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Cellar' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Wines & Save/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [, preset, name, opts] = h.create.mock.calls[0];
    expect(preset).toMatchObject({ key: 'wines' });
    expect(name).toBe('Cellar');
    expect(h.saveCustom).toHaveBeenCalledWith('me', expect.objectContaining({ id: opts.id, name: 'Cellar' }), expect.objectContaining({ name: 'Barolo Ravera', picked: null }), { statusId: `${opts.id}-want`, typeIds: [] });
    expect(h.toasts.find((x) => x.kind === 'success')?.msg).toBe('Saved to Cellar');
  });

  it('if the list is made but the item fails, Try again saves the item without making a second list', async () => {
    h.saveCustom.mockResolvedValueOnce({ status: 'error', error: new Error('offline') });
    const { onClose } = renderSheet(wine);
    fireEvent.click(await screen.findByRole('button', { name: /Create Wines & Save/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Wines was created, but “Barolo Ravera” didn\'t save.');
    expect(h.toasts.some((x) => x.kind === 'success')).toBe(false);
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.saveCustom).toHaveBeenCalledTimes(2);
  });

  it('if the list itself fails, Try again reuses the same list id (so a lost answer can\'t make two)', async () => {
    h.create.mockResolvedValueOnce({ status: 'error', error: new Error('offline') });
    renderSheet(wine);
    fireEvent.click(await screen.findByRole('button', { name: /Create Wines & Save/ }));
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(2));
    expect(h.create.mock.calls[0][3].id).toBe(h.create.mock.calls[1][3].id);
  });
});

describe('community items: only what may be copied', () => {
  it('an anonymous list hands over the item\'s name only - never the owner\'s rating', () => {
    const onSave = vi.fn();
    render(
      <DiscoverableListView
        onSave={onSave}
        list={{ token: 't', title: 'Bottles', icon: '🍷', rating_mode: 'scale_10', statuses: ['Tried'], types: [], items: [{ name: 'Txakoli', status: 'Tried', types: [], rating: 9 }], is_owner: false }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save Txakoli' }));
    expect(onSave).toHaveBeenCalledWith({ name: 'Txakoli' });
  });

  it('an identified list hands over the name and, only where locations are shown, the place - never notes, rating, price or photos', () => {
    const onSave = vi.fn();
    const item = { id: 'i', list_id: 'l', name: 'Le Bistro', address: '1 Rue', latitude: 48.8, longitude: 2.3, apple_place_id: 'P9', notes: 'secret', rating: 9, price_level: 3 } as never;
    const { rerender } = render(<SaveItemButton item={item} list={list('l', 'Paris', '🌍', { show_location: false })} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save Le Bistro' }));
    expect(onSave).toHaveBeenLastCalledWith({ name: 'Le Bistro', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'travel' });
    rerender(<SaveItemButton item={item} list={list('l', 'Paris', '📋')} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save Le Bistro' }));
    // An older icon-less list: the place comes along, the preset is asked.
    expect(onSave).toHaveBeenLastCalledWith({ name: 'Le Bistro', appleId: 'P9', address: '1 Rue', latitude: 48.8, longitude: 2.3, category: null, presetKey: null });
  });
});

describe('helpers', () => {
  it('knows where something is already saved: by Apple ID for places, by name otherwise', () => {
    const e = (source: 'restaurants' | 'list', listId: string | null, appleId: string | null, name: string) => ({ source, listId, appleId, name });
    const entries = [e('restaurants', null, 'R1', 'Osteria'), e('list', 'w', null, 'Barolo'), e('list', 'x', 'R2', 'Osteria')];
    expect(savedKeysFor(entries, { appleId: 'R1', name: 'Osteria' })).toEqual(['restaurants']);
    expect(savedKeysFor(entries, { appleId: null, name: ' barolo ' })).toEqual(['custom:w']);
  });

  it('discovery cache keys are per viewer', () => {
    expect(exploreKeys.places('all', 'a')).not.toEqual(exploreKeys.places('all', 'b'));
    expect(RESTAURANTS_DESTINATION.key).toBe('restaurants');
  });
});

describe('CP5 presets in quick save', () => {
  beforeEach(() => {
    h.create.mockImplementation(async (_u: string, p: { icon: string; statuses: string[] }, name: string, o: { id: string }) => {
      h.lists[o.id] = list(o.id, name, p.icon);
      h.statuses[o.id] = p.statuses.map((s, i) => ({ id: `${o.id}-${i}`, name: s }));
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
  });

  it('a nightlife place found on All Places offers "Create Bars & Nightlife & Save" and starts as "Want to Go"', async () => {
    const { onClose } = renderSheet(place({ name: 'The Violet Hour', appleId: 'N1', category: 'Nightlife' }), { filterId: 'all' });
    fireEvent.click(await screen.findByRole('button', { name: /Create Bars & Nightlife & Save/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [, p, name, o] = h.create.mock.calls[0];
    expect(p.key).toBe('bars_nightlife');
    expect(name).toBe('Bars & Nightlife');
    expect(h.saveCustom).toHaveBeenCalledWith('me', expect.objectContaining({ icon: '🍹' }), expect.objectContaining({ name: 'The Violet Hour', picked: { applePlaceId: 'N1', appleAddress: '402 N Wells St' } }), { statusId: `${o.id}-0`, typeIds: [] });
  });

  it('a museum on All Places goes to Things to Do; an existing Travel list is offered under "Also fits", not chosen', async () => {
    const trip = list('t', 'Japan trip', '🌍');
    h.dests = { custom: [custom(trip)], shared: [] };
    h.statuses = { t: [{ id: 't-plan', name: 'Planned' }, { id: 't-v', name: 'Visited' }] };
    renderSheet(place({ name: 'Art Institute', appleId: 'M1', category: 'Museum' }), { filterId: 'all' });
    expect(await screen.findByRole('button', { name: /Create Things to Do & Save/ })).toBeTruthy();
    const also = screen.getByRole('region', { name: 'Also fits' });
    fireEvent.click(within(also).getByRole('button', { name: 'Save to Japan trip' }));
    // Travel's own wishlist status, "Planned".
    await waitFor(() => expect(h.saveCustom).toHaveBeenCalledWith('me', trip, expect.anything(), { statusId: 't-plan', typeIds: [] }));
    expect(h.create).not.toHaveBeenCalled();
  });

  it('on the Travel chip the same museum goes to the Travel list by default', async () => {
    const trip = list('t', 'Japan trip', '🌍');
    h.dests = { custom: [custom(trip)], shared: [] };
    renderSheet(place({ name: 'Art Institute', appleId: 'M1', category: 'Museum' }), { filterId: 'travel' });
    expect(await screen.findByRole('button', { name: 'Save to Japan trip' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Create Things to Do/ })).toBeNull();
  });

  it('a thing to do without any address can be added by hand and starts as "Want to Do"', async () => {
    const { onClose } = renderSheet({ name: 'Pottery class', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'things_to_do' });
    fireEvent.click(await screen.findByRole('button', { name: /Create Things to Do & Save/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const o = h.create.mock.calls[0][3];
    expect(h.saveCustom).toHaveBeenCalledWith('me', expect.anything(), expect.objectContaining({ name: 'Pottery class', picked: null, latitude: null }), { statusId: `${o.id}-0`, typeIds: [] });
    expect(h.statuses[o.id][0].name).toBe('Want to Do');
  });
});

describe('CP5 fix: a save that went through although its answer was lost', () => {
  it('existing list: the retry finds it, reports it saved - and offers no Undo', async () => {
    h.saveRestaurant
      .mockResolvedValueOnce({ status: 'error', error: new Error('response lost') })
      .mockResolvedValueOnce({ status: 'duplicate' });
    const { onClose } = renderSheet(place());
    fireEvent.click(await screen.findByRole('button', { name: 'Save to My Restaurants' }));
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const t = h.toasts.find((x) => x.kind === 'success')!;
    expect(t.msg).toBe('“Osteria Lumen” is in My Restaurants');
    expect(t.opts?.action).toMatchObject({ label: 'View list' });
    expect(t.opts?.cancel).toBeUndefined();
    expect(h.saveRestaurant).toHaveBeenCalledTimes(2);
  });

  it('a duplicate without an earlier uncertain save is still "Already in" (a pre-existing item is never claimed or undone)', async () => {
    h.saveRestaurant.mockResolvedValueOnce({ status: 'duplicate' });
    const { onClose } = renderSheet(place());
    fireEvent.click(await screen.findByRole('button', { name: 'Save to My Restaurants' }));
    expect(await screen.findByText('Already in My Restaurants.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(h.toasts.some((x) => x.kind === 'success')).toBe(false);
  });

  it('new list: the item landed but the answer was lost - the retry confirms it, no second list, no second item, no Undo', async () => {
    h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
      h.lists[o.id] = list(o.id, name, '🍷');
      h.statuses[o.id] = [{ id: 'w', name: 'Want to Try' }];
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
    h.saveCustom
      .mockResolvedValueOnce({ status: 'error', error: new Error('response lost') })
      .mockResolvedValueOnce({ status: 'duplicate' });
    const { onClose } = renderSheet({ name: 'Barolo', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'wines' });
    fireEvent.click(await screen.findByRole('button', { name: /Create Wines & Save/ }));
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.saveCustom).toHaveBeenCalledTimes(2);
    const t = h.toasts.find((x) => x.kind === 'success')!;
    expect(t.msg).toBe('“Barolo” is in Wines');
    expect(t.opts?.cancel).toBeUndefined();
  });

  it('a thrown list-creation error is reported, and the retry reuses the same list id', async () => {
    h.create
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementationOnce(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
        h.lists[o.id] = list(o.id, name, '🍷');
        h.statuses[o.id] = [{ id: 'w', name: 'Want to Try' }];
        return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
      });
    const { onClose } = renderSheet({ name: 'Barolo', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'wines' });
    fireEvent.click(await screen.findByRole('button', { name: /Create Wines & Save/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't create Wines");
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.create.mock.calls[0][3].id).toBe(h.create.mock.calls[1][3].id);
  });

  it('a list whose statuses never got created: nothing is saved without a status; the retry finishes setup, then saves', async () => {
    let call = 0;
    h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
      call += 1;
      h.lists[o.id] = list(o.id, name, '🍷');
      // First time the statuses are missing (incomplete setup); the retry completes them.
      h.statuses[o.id] = call === 1 ? [] : [{ id: 'w', name: 'Want to Try' }];
      return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
    });
    const { onClose } = renderSheet({ name: 'Barolo', appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: 'wines' });
    fireEvent.click(await screen.findByRole('button', { name: /Create Wines & Save/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("isn't fully set up yet");
    expect(h.saveCustom).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.create).toHaveBeenCalledTimes(2);
    expect(h.create.mock.calls[0][3].id).toBe(h.create.mock.calls[1][3].id);
    expect(h.saveCustom).toHaveBeenCalledWith('me', expect.anything(), expect.anything(), { statusId: 'w', typeIds: [] });
    expect(h.toasts.find((x) => x.kind === 'success')?.msg).toBe('Saved to Wines');
  });
});

// ---------------------------------------------------------------------------- CP26.2: place after a quick save
describe('choosing a place right after a quick save', () => {
  it('a beer saved to a Beers list offers Choose…; the selector writes the chosen origin to that item only', async () => {
    const beers = list('bz', 'Beers', '🍺');
    h.dests = { custom: [custom(beers)], shared: [] };
    h.statuses = { bz: [{ id: 'bz-want', name: 'Want to Try' }, { id: 'bz-tried', name: 'Tried' }] };
    h.geoTarget = { kind: 'item', listId: 'bz', itemId: 'item-1', key: 'c_made_in' };
    renderSheet(place({ name: 'Weissbier', appleId: null, latitude: null, longitude: null, address: null, category: null, presetKey: 'beers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Beers' }));
    await waitFor(() => expect(h.toasts.some((t) => t.msg === 'Add an origin?')).toBe(true));
    const offer = h.toasts.find((t) => t.msg === 'Add an origin?')!;
    expect(offer.opts?.action?.label).toBe('Choose…');
    act(() => offer.opts!.action!.onClick());
    const picker = await screen.findByTestId('geo-picker');
    fireEvent.change(within(picker).getAllByRole('textbox')[0], { target: { value: 'Bavaria' } });
    fireEvent.click((await within(picker).findByText('Bavaria')).closest('button')!);
    await waitFor(() => expect(h.applyGeo).toHaveBeenCalledWith('me', h.geoTarget, 'Bavaria, Germany'));
    expect(h.toasts.find((t) => t.kind === 'success' && t.msg === 'Origin added')).toBeTruthy();
  });

  it('with a suggestion, Add uses it and Choose… opens the selector instead; nothing is written without a tap', async () => {
    const wines = list('w', 'Wines', '🍷');
    h.dests = { custom: [custom(wines)], shared: [] };
    h.statuses = { w: [{ id: 'w-want', name: 'Want to Try' }] };
    h.geoTarget = { kind: 'item', listId: 'w', itemId: 'item-1', key: 'c_region' };
    renderSheet(place({ name: 'Chianti Classico', appleId: null, latitude: null, longitude: null, address: null, category: null, presetKey: 'wines' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Wines' }));
    await waitFor(() => expect(h.toasts.some((t) => /^Region: /.test(t.msg))).toBe(true));
    const offer = h.toasts.find((t) => /^Region: /.test(t.msg))!;
    expect(offer.opts?.cancel?.label).toBe('Choose…');
    expect(h.applyGeo).not.toHaveBeenCalled();
    act(() => { void offer.opts!.cancel!.onClick(); });
    expect(await screen.findByTestId('geo-picker')).toBeTruthy();
    expect(h.applyGeo).not.toHaveBeenCalled();
  });

  it('a list without the place field offers nothing', async () => {
    const beers = list('bz', 'Beers', '🍺');
    h.dests = { custom: [custom(beers)], shared: [] };
    h.statuses = { bz: [{ id: 'bz-want', name: 'Want to Try' }] };
    renderSheet(place({ name: 'Weissbier', appleId: null, latitude: null, longitude: null, address: null, category: null, presetKey: 'beers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Beers' }));
    await waitFor(() => expect(h.toasts.some((t) => t.kind === 'success')).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(h.toasts.some((t) => /origin/i.test(t.msg))).toBe(false);
  });
});
