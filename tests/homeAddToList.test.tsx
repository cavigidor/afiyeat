/**
 * Home / Explore / Search "Add to a list" (AddExplorePlaceDialog) is the
 * universal Add Item form with the place filled in. The destination list
 * decides the fields - the same ones as adding from inside that list - and
 * saving goes through lib/listItemSave.ts.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddExplorePlaceDialog } from '@/components/explore/AddExplorePlaceDialog';
import { AddItemDialog } from '@/components/lists/AddItemDialog';
import { AddCustomListItemDialog } from '@/components/lists/AddCustomListItemDialog';
import type { ExplorePlace } from '@/components/explore/ExplorePlaceCard';
import type { CustomList } from '@/components/lists/CreateListDialog';
import {
  fetchAddDestinations,
  fetchFolders,
  fetchListStatuses,
  fetchListTypes,
  readLastDestination,
  type AddDestination,
} from '@/lib/addDestinations';
import { saveCustomListItem, saveRestaurant, saveSharedListItem, type SaveResult } from '@/lib/listItemSave';
import { fetchSharedList, type SharedList } from '@/lib/sharedLists';

// Radix's Slider (the 10-point rating) measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: { dismiss: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/native', () => ({ isNative: () => false, capturePhoto: vi.fn() }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn() }));
vi.mock('@/lib/contentFilter', () => ({ blockedByContentFilter: () => false }));
vi.mock('@/hooks/usePlaceAutocomplete', () => ({ usePlaceAutocomplete: () => ({
  searchQuery: '', setSearchQuery: vi.fn(), searchResults: [], searching: false,
  setShowResults: vi.fn(), noResults: false, dropdownVisible: false, selectPlace: vi.fn(), resetSearch: vi.fn(),
}) }));
vi.mock('@/lib/addDestinations', async (original) => ({
  ...await original<typeof import('@/lib/addDestinations')>(),
  fetchAddDestinations: vi.fn(), fetchListStatuses: vi.fn(), fetchListTypes: vi.fn(),
  fetchFolders: vi.fn(), readLastDestination: vi.fn(), rememberDestination: vi.fn(),
}));
vi.mock('@/lib/sharedLists', async (original) => ({
  ...await original<typeof import('@/lib/sharedLists')>(),
  fetchSharedList: vi.fn(),
}));
vi.mock('@/lib/listItemSave', async (original) => ({
  ...await original<typeof import('@/lib/listItemSave')>(),
  saveCustomListItem: vi.fn(), saveRestaurant: vi.fn(), saveSharedListItem: vi.fn(),
}));

// -- Three differently configured lists, a shared list, and My Restaurants ---

const listBase: CustomList = {
  id: '', name: '', icon: '📋', color: '#000000', show_location: true, show_price: true, price_mode: 'dollar',
  show_rating: true, rating_mode: 'stars_5', show_notes: true, show_photos: true,
  status_todo_label: '', status_done_label: '',
};
const coffeeList: CustomList = { ...listBase, id: 'coffee', name: 'Coffee Shops', icon: '☕', show_photos: false };
const booksList: CustomList = {
  ...listBase, id: 'books', name: 'Books', icon: '📚', show_location: false, show_price: false, rating_mode: 'scale_10',
};
const wishList: CustomList = {
  ...listBase, id: 'wish', name: 'Gift ideas', icon: '🎁', show_rating: false, show_notes: false, show_photos: false,
  price_mode: 'manual',
};
const custom = (list: CustomList): AddDestination => ({ kind: 'custom', key: `custom:${list.id}`, label: list.name, icon: list.icon, list });
const shared: AddDestination = { kind: 'shared', key: 'shared:s1', label: 'Date nights', icon: '👥', listId: 's1', partnerName: 'Sam' };

// CP15.1: a shared list has its own settings, like a personal list (price $, rating 1-10, no photos here).
const sharedList = {
  ...listBase, id: 's1', name: 'Date nights', icon: '🍽️', rating_mode: 'scale_10', show_photos: false,
  kind: 'shared', user_a: 'owner', user_b: 'sam', v2: true,
} as SharedList;
const SHARED_STATUSES = [
  { id: 'st-togo', name: 'To Go', sort_order: 0, meaning: 'wish' as const },
  { id: 'st-been', name: 'Been There', sort_order: 1, meaning: 'done' as const },
];

const STATUSES: Record<string, { id: string; name: string; sort_order: number }[]> = {
  coffee: [{ id: 'try', name: 'Want to try', sort_order: 0 }, { id: 'been', name: 'Been', sort_order: 1 }],
  books: [{ id: 'want', name: 'Want to Read', sort_order: 0 }, { id: 'read', name: 'Read', sort_order: 1 }],
  wish: [{ id: 'idea', name: 'Idea', sort_order: 0 }],
};
const TYPES: Record<string, { id: string; name: string; color: string; sort_order: number }[]> = {
  coffee: [{ id: 'espresso', name: 'Espresso', color: '#333', sort_order: 0 }, { id: 'pour', name: 'Pour-over', color: '#666', sort_order: 1 }],
  books: [{ id: 'scifi', name: 'Sci-fi', color: '#00f', sort_order: 0 }],
  wish: [],
};
const FOLDERS = [{ id: 'f-cafe', name: 'Cafe', color: '#a50' }, { id: 'f-bar', name: 'Bar', color: '#05a' }];
const withList = (listId: string) => <T,>(rows: T[]) => rows.map((r) => ({ ...r, list_id: listId, user_id: 'owner' }));

const sawada: ExplorePlace = {
  place_id: 'A1', name: 'Sawada Coffee', address: '112 N Green St, Chicago, IL 60607, United States',
  latitude: 41.883, longitude: -87.649, category: 'Cafe', price_level: 1, avg_rating: 8.4, rating_count: 4,
  contributor_count: 4, apple_place_id: 'A1',
};
const legacy: ExplorePlace = { ...sawada, place_id: 'mapbox.poi.123', apple_place_id: null, name: 'Old Spot', category: 'Restaurant' };

const saved: SaveResult = { status: 'saved', id: 'new', photos: { uploaded: 0, failed: 0 } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAddDestinations).mockResolvedValue({ custom: [custom(coffeeList), custom(booksList), custom(wishList)], shared: [shared] });
  vi.mocked(fetchListStatuses).mockImplementation(async (id) => withList(id)(STATUSES[id]) as never);
  vi.mocked(fetchListTypes).mockImplementation(async (id) => withList(id)(TYPES[id]) as never);
  vi.mocked(fetchFolders).mockResolvedValue(FOLDERS);
  vi.mocked(readLastDestination).mockReturnValue(null);
  vi.mocked(saveCustomListItem).mockResolvedValue(saved);
  vi.mocked(saveRestaurant).mockResolvedValue(saved);
  vi.mocked(saveSharedListItem).mockResolvedValue(saved);
  vi.mocked(fetchSharedList).mockResolvedValue({ list: sharedList, statuses: SHARED_STATUSES, types: [] });
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactNode) => (
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <QueryClientProvider client={client()}>{ui}</QueryClientProvider>
  </MemoryRouter>
);

function openFromHome(place: ExplorePlace | null = sawada) {
  const onOpenChange = vi.fn();
  render(wrap(<AddExplorePlaceDialog open onOpenChange={onOpenChange} place={place} />));
  return { onOpenChange };
}

const user = () => userEvent.setup();
async function chooseList(label: string) {
  const u = user();
  await u.click(screen.getByRole('combobox', { name: 'Add to' }));
  await u.click(await screen.findByRole('option', { name: new RegExp(label) }));
  await screen.findByRole('button', { name: `Add to ${label}` });
}
/**
 * Which fields a form shows. CP15.1: every editor marks its sections with data-field (the same names
 * as before: "Rating /10", "Price $", ...), so the Home-origin form and the in-list form compare directly.
 */
function fieldsShown(root: HTMLElement = document.body): string[] {
  return [...new Set(Array.from(root.querySelectorAll('[data-field]')).map((e) => e.getAttribute('data-field')!))].sort();
}

/** The address, as its summary row shows it. */
const addressShown = () => screen.getByTestId('row-location').textContent ?? '';
const status = (name: string) => screen.findByRole('radio', { name });
/** Notes live on their own page: open it, type, come back. */
function typeNotes(text: string) {
  fireEvent.click(screen.getByTestId('row-notes'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
}
const notesShown = () => screen.getByTestId('row-notes').textContent ?? '';

const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe('Home-origin Add to a list', () => {
  it('opens the full form with the place filled in, not a one-tap save', async () => {
    openFromHome();
    expect(await screen.findByRole('heading', { name: 'Add to a list' })).toBeTruthy();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    expect(value('Name')).toBe('Sawada Coffee');
    expect(addressShown()).toContain(sawada.address);
    // Nothing is saved until the user presses Add.
    expect(saveRestaurant).not.toHaveBeenCalled();
    expect(saveCustomListItem).not.toHaveBeenCalled();
    // The place is already found, so no place search.
    expect(document.querySelector('[data-field="Search"]')).toBeNull();
  });

  it('My Restaurants: To Go / Been There, its types, rating once Been There, price/notes/photos', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    expect(await status('To Go')).toBeTruthy();
    expect(await screen.findByText('Cafe')).toBeTruthy();
    expect(document.querySelector('[data-field^="Rating"]')).toBeNull(); // To Go isn't rated, as in My Restaurants
    fireEvent.click(await status('Been There'));
    expect(fieldsShown()).toEqual(['Address', 'Name', 'Notes', 'Photos', 'Price $', 'Rating /10', 'Status', 'Types']);
  });

  it('Coffee Shops list: its statuses, its types, 5-star rating, $ price, notes, no photos', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Coffee Shops');
    expect(await status('Want to try')).toBeTruthy();
    expect(await status('Been')).toBeTruthy();
    expect(await screen.findByText('Espresso')).toBeTruthy();
    expect(fieldsShown()).toEqual(['Address', 'Name', 'Notes', 'Price $', 'Rating /5', 'Status', 'Types']);
    expect(addressShown()).toContain(sawada.address); // still filled in
  });

  it('Books list: no location or price, 10-point rating, notes and photos; name kept', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Books');
    await status('Want to Read');
    expect(fieldsShown()).toEqual(['Name', 'Notes', 'Photos', 'Rating /10', 'Status', 'Types']);
    expect(screen.getByText("Books doesn't keep locations, so only the name is saved.")).toBeTruthy();
    expect(value('Name')).toBe('Sawada Coffee');
  });

  it('a list with rating, notes and photos turned off never shows them; typed price', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Gift ideas');
    // One status: nothing to choose, so no status control (the item goes to "Idea").
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Gift ideas' }).hasAttribute('disabled')).toBe(false));
    expect(fieldsShown()).toEqual(['Address', 'Name', 'Price typed']);
  });

  it('shared list: its own statuses and fields, as from inside it (CP15.1)', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Date nights');
    await status('To Go');
    expect(fieldsShown()).toEqual(['Address', 'Name', 'Notes', 'Price $', 'Rating /10', 'Status']);
    expect(screen.getByText('Shared with Sam')).toBeTruthy();
  });

  it('shared list: the same fields as adding from inside it', async () => {
    const { unmount } = render(wrap(
      <AddCustomListItemDialog open onOpenChange={() => {}} onSuccess={() => {}} list={sharedList} statuses={SHARED_STATUSES} types={[]} />,
    ));
    const expected = fieldsShown().filter((f) => f !== 'Search');
    unmount();
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Date nights');
    await status('To Go');
    expect(fieldsShown()).toEqual(expected);
  });
});

describe('same fields as adding from inside the list', () => {
  async function inListFields(list: CustomList) {
    const { unmount } = render(wrap(
      <AddCustomListItemDialog
        open onOpenChange={() => {}} onSuccess={() => {}} list={list}
        statuses={withList(list.id)(STATUSES[list.id]) as never} types={withList(list.id)(TYPES[list.id]) as never}
      />,
    ));
    const fields = fieldsShown().filter((f) => f !== 'Search'); // Home already has the place
    unmount();
    return fields;
  }

  it.each([
    ['Coffee Shops', coffeeList, 'Want to try'],
    ['Books', booksList, 'Want to Read'],
    ['Gift ideas', wishList, 'Idea'],
  ] as const)('%s', async (label, list, firstStatus) => {
    const expected = await inListFields(list);
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList(label);
    await waitFor(() => expect(screen.getByRole('button', { name: `Add to ${label}` }).hasAttribute('disabled')).toBe(false));
    void firstStatus;
    expect(fieldsShown()).toEqual(expected);
  });
});

describe('saving', () => {
  it('saves to a custom list with what the user chose, by Apple ID', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Coffee Shops');
    fireEvent.click(await status('Been'));
    fireEvent.click(await screen.findByText('Pour-over'));
    // The rating starts at 4 stars on the first tap.
    fireEvent.click(screen.getByRole('button', { name: 'Raise rating' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to Coffee Shops' }));
    await waitFor(() => expect(saveCustomListItem).toHaveBeenCalledTimes(1));
    const [uid, list, item, fields] = vi.mocked(saveCustomListItem).mock.calls[0];
    expect(uid).toBe('owner');
    expect(list.id).toBe('coffee');
    expect(item).toMatchObject({ name: 'Sawada Coffee', picked: { applePlaceId: 'A1' } });
    expect(fields).toMatchObject({ statusId: 'been', typeIds: ['pour'], rating: 4 });
  });

  it('saves to My Restaurants with status, types, rating and Apple category', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    fireEvent.click(await status('Been There'));
    fireEvent.click(await screen.findByText('Cafe'));
    fireEvent.click(screen.getByRole('button', { name: 'Add to My Restaurants' }));
    await waitFor(() => expect(saveRestaurant).toHaveBeenCalledTimes(1));
    const [, item, fields] = vi.mocked(saveRestaurant).mock.calls[0];
    expect(item).toMatchObject({ name: 'Sawada Coffee', picked: { applePlaceId: 'A1', category: 'Cafe' }, placeId: null });
    expect(fields).toMatchObject({ status: 'went_to', folderIds: ['f-cafe'], category: 'Cafe' });
  });

  it('keeps an older place id (never the synthetic "nm:" key) for a place without an Apple ID', async () => {
    openFromHome(legacy);
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to My Restaurants' }));
    await waitFor(() => expect(saveRestaurant).toHaveBeenCalledTimes(1));
    const [, item, fields] = vi.mocked(saveRestaurant).mock.calls[0];
    expect(item).toMatchObject({ name: 'Old Spot', picked: null, placeId: 'mapbox.poi.123', latitude: legacy.latitude });
    expect(fields.category).toBe('Restaurant');
  });

  it('does not store the synthetic name+address key as a place id', async () => {
    openFromHome({ ...legacy, place_id: 'nm:abc123' });
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to My Restaurants' }));
    await waitFor(() => expect(saveRestaurant).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveRestaurant).mock.calls[0][1].placeId).toBeNull();
  });

  it('saves to a shared list as a member', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Date nights');
    fireEvent.click(await status('Been There'));
    fireEvent.click(screen.getByRole('button', { name: 'Add to Date nights' }));
    await waitFor(() => expect(saveSharedListItem).toHaveBeenCalledTimes(1));
    const [uid, list, item, fields, statuses] = vi.mocked(saveSharedListItem).mock.calls[0];
    expect(uid).toBe('owner');
    expect(list).toMatchObject({ id: 's1', kind: 'shared' });
    expect(item).toMatchObject({ name: 'Sawada Coffee', picked: expect.objectContaining({ applePlaceId: 'A1' }) });
    expect(fields).toMatchObject({ statusId: 'st-been', typeIds: [] });
    expect(statuses).toBe(SHARED_STATUSES);
  });

  it('does not store a location on a list that has none', async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Books');
    await status('Want to Read');
    fireEvent.click(screen.getByRole('button', { name: 'Add to Books' }));
    await waitFor(() => expect(saveCustomListItem).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveCustomListItem).mock.calls[0][2]).toMatchObject({
      name: 'Sawada Coffee', address: null, latitude: null, longitude: null, picked: null, placeId: null,
    });
  });

  it('a failed save keeps everything entered, and retrying works', async () => {
    vi.mocked(saveCustomListItem).mockResolvedValueOnce({ status: 'error', error: new Error('network down') });
    const { onOpenChange } = openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Coffee Shops');
    fireEvent.click(await screen.findByText('Espresso'));
    typeNotes('Get the Mean Mug');
    fireEvent.click(screen.getByRole('button', { name: 'Add to Coffee Shops' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn't add to Coffee Shops: network down/);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(value('Name')).toBe('Sawada Coffee');
    expect(notesShown()).toContain('Get the Mean Mug');
    fireEvent.click(screen.getByRole('button', { name: 'Add to Coffee Shops' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(vi.mocked(saveCustomListItem).mock.calls[1][3]).toMatchObject({ typeIds: ['espresso'], notes: 'Get the Mean Mug' });
  });

  it('a duplicate keeps the draft and says so', async () => {
    vi.mocked(saveRestaurant).mockResolvedValueOnce({ status: 'duplicate' });
    const { onOpenChange } = openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to My Restaurants' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already on My Restaurants/);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(value('Name')).toBe('Sawada Coffee');
  });
});

describe('switching lists', () => {
  it("drops the old list's statuses, types and an incompatible rating; keeps the place and notes", async () => {
    openFromHome();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    await chooseList('Coffee Shops');
    fireEvent.click(await screen.findByText('Espresso'));
    fireEvent.click(screen.getByRole('button', { name: 'Raise rating' }));
    typeNotes('Oat milk');

    await chooseList('Books'); // 10-point scale: the 5-star rating can't carry over
    await status('Want to Read');
    expect(screen.getByRole('button', { name: 'Rating: not set. Tap to set' })).toBeTruthy();
    expect(notesShown()).toContain('Oat milk');

    await chooseList('Coffee Shops');
    await status('Want to try');
    expect(addressShown()).toContain(sawada.address); // kept while hidden on Books
    fireEvent.click(screen.getByRole('button', { name: 'Add to Coffee Shops' }));
    await waitFor(() => expect(saveCustomListItem).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveCustomListItem).mock.calls[0][3]).toMatchObject({ typeIds: [], rating: null, notes: 'Oat milk', statusId: 'try' });
  });

  it('starts on the last list used, when it still exists', async () => {
    vi.mocked(readLastDestination).mockReturnValue('custom:coffee');
    openFromHome();
    expect(await screen.findByRole('button', { name: 'Add to Coffee Shops' })).toBeTruthy();
    expect(value('Name')).toBe('Sawada Coffee');
  });
});

describe('existing flows', () => {
  it('Add item from Lists still starts empty with place search', async () => {
    render(wrap(<AddItemDialog open onOpenChange={() => {}} />));
    expect(await screen.findByRole('heading', { name: 'Add item' })).toBeTruthy();
    await screen.findByRole('button', { name: 'Add to My Restaurants' });
    expect(value('Name')).toBe('');
    // The name field searches Apple Maps.
    expect(document.querySelector('[data-field="Search"]')).toBeTruthy();
  });

  it('nothing opens without a place', () => {
    openFromHome(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Explore (which took over Home in CP3) and Search both use this dialog', () => {
    for (const file of ['src/pages/Explore.tsx', 'src/pages/Search.tsx']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/<AddExplorePlaceDialog\b/);
    }
  });
});
