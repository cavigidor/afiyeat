/**
 * CP27 "Import from Google Maps", end to end in the CP12 sheet with synthetic Takeout fixtures: choose the
 * file → choose lists → review (place list types only, search, filter by list, select / deselect all,
 * notes only if chosen, links kept, "been there" only if confirmed) → import. Unsupported and malformed files
 * are refused; nothing is written before Import.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type { CustomList } from '@/components/lists/CreateListDialog';

const h = vi.hoisted(() => ({
  user: { id: 'me' } as { id: string } | null,
  dests: { custom: [] as unknown[], shared: [] as unknown[] },
  statuses: {} as Record<string, { id: string; name: string }[]>,
  lists: {} as Record<string, unknown>,
  saveCustom: vi.fn(),
  saveRestaurant: vi.fn(),
  create: vi.fn(),
  ensure: vi.fn(),
  writeLink: vi.fn(),
  writes: [] as string[],
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, loading: false }) }));
vi.mock('@/lib/listItemSave', () => ({ saveCustomListItem: h.saveCustom, saveRestaurant: h.saveRestaurant }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: h.create }));
vi.mock('@/lib/addDestinations', async (orig) => ({
  ...(await orig<typeof import('@/lib/addDestinations')>()),
  fetchAddDestinations: async () => h.dests,
  fetchListStatuses: async (id: string) => h.statuses[id] ?? [],
}));
vi.mock('@/lib/geo/applyGeo', async (orig) => ({
  ...(await orig<typeof import('@/lib/geo/applyGeo')>()),
  ensureGoogleMapsField: h.ensure,
  writeEmptyOwnerText: h.writeLink,
  geoTargetFor: async () => null,
}));
vi.mock('@/lib/itemDetails', async (orig) => ({ ...(await orig<typeof import('@/lib/itemDetails')>()), fetchListValues: async () => ({}) }));
vi.mock('@/hooks/useGeoCatalog', () => ({ useGeoCatalog: () => null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => { filters.push([c, v]); return q; };
      q.order = () => q;
      q.range = async () => ({ data: [], error: null });
      q.limit = async () => ({ data: [], error: null });
      q.single = async () => {
        const id = filters.find(([c]) => c === 'id')?.[1] as string;
        return { data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') };
      };
      q.insert = () => { h.writes.push(table); return { select: () => ({ single: async () => ({ data: null, error: null }) }) }; };
      q.update = () => { h.writes.push(table); return { eq: async () => ({ error: null }) }; };
      return q;
    },
  },
}));

import { ImportListSheet } from '@/components/lists/ImportListSheet';

const gid = (n: number) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const url = (name: string, n?: number) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}${n ? `&query_place_id=${gid(n)}` : ''}`;
const csv = (rows: [string, string, string][]) =>
  `Saved places\n\nTitle,Note,URL,Tags,Comment\n${rows.map(([t, n, u]) => [t, n, u, '', ''].map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')}\n`;
const TAKEOUT = zipSync({
  'Takeout/Saved/Want to go.csv': strToU8(csv([['Aba', 'Rooftop, book ahead', url('Aba', 1)], ['Monteverde', '', url('Monteverde', 2)], ['Kasama', '', url('Kasama', 3)]])),
  'Takeout/Saved/Favorites.csv': strToU8(csv([['Café de Flore', 'Le "vrai" café', url('Café de Flore', 4)], ['Aba', '', url('Aba', 1)]])),
  'Takeout/Mail/All mail.mbox': strToU8('From: private\n'),
});

let client: QueryClient;
function renderSheet() {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ImportListSheet open onOpenChange={vi.fn()} initialSource="google" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const choose = (bytes: Uint8Array, name: string, type = 'application/zip') =>
  fireEvent.change(screen.getByLabelText('Choose the Google Takeout file'), { target: { files: [new File([bytes], name, { type })] } });
const rowNames = () => screen.getAllByTestId('import-row').map((r) => (within(r).getAllByRole('textbox')[0] as HTMLInputElement).value);

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.user = { id: 'me' }; h.dests = { custom: [], shared: [] }; h.statuses = {}; h.lists = {}; h.writes = [];
  h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { id: string }) => ({ status: 'saved', id: b.id, photos: { uploaded: 0, failed: 0 } }));
  h.ensure.mockResolvedValue(true);
  h.writeLink.mockResolvedValue(true);
  h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
    h.lists[o.id] = { id: o.id, name, icon: '🍽️', color: '#000', show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10', show_notes: true, show_photos: true } as CustomList;
    h.statuses[o.id] = [{ id: `${o.id}-want`, name: 'Want to Go' }, { id: `${o.id}-been`, name: 'Been' }];
    return { status: 'created', id: o.id, categoriesMissing: false, fields: 'saved', categoryNames: [] };
  });
});

describe('Import from Google Maps', () => {
  it('opens on Google Maps with Takeout instructions; the file is read on the phone', () => {
    renderSheet();
    expect(screen.getByRole('radio', { name: 'Google Maps' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('link', { name: /Open Google Takeout/ }).getAttribute('href')).toBe('https://takeout.google.com/');
    expect(screen.getByText(/nothing is uploaded/)).toBeTruthy();
    expect(screen.getByLabelText('Choose the Google Takeout file').getAttribute('accept')).toContain('.zip');
  });

  it('refuses an unsupported file and a corrupt archive', async () => {
    renderSheet();
    choose(strToU8('%PDF'), 'list.pdf', 'application/pdf');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Choose the .zip file/);
    choose(strToU8('PK not really'), 'takeout.zip');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn't open this .zip/);
    expect(h.writes).toEqual([]);
  });

  it('lists → review → import: only what the person chose, as places to try, with links kept', async () => {
    renderSheet();
    choose(TAKEOUT, 'takeout-20261218.zip');
    await screen.findByTestId('import-google-lists');
    expect(screen.getByText('Favorites')).toBeTruthy();
    expect(screen.getByText('Want to go')).toBeTruthy();
    // Deselect all, then choose both again, and review.
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect((screen.getByRole('button', { name: /^Review 0 places/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review 5 places' }));
    await screen.findByTestId('import-review');

    // The same Aba saved in two lists: the repeat is skipped by default.
    expect(rowNames()).toEqual(['Café de Flore', 'Aba', 'Aba', 'Monteverde', 'Kasama']);
    expect(screen.getByText(/Repeated above/)).toBeTruthy();

    // Place list types only.
    const types = within(screen.getByRole('radiogroup', { name: 'List type' }));
    expect(types.queryByRole('radio', { name: /Wines/ })).toBeNull();
    expect(types.queryByRole('radio', { name: /Books/ })).toBeNull();
    fireEvent.click(types.getByRole('radio', { name: /Restaurants/ }));

    // Search and filter by list.
    fireEvent.change(screen.getByLabelText('Search places'), { target: { value: 'flore' } });
    expect(rowNames()).toEqual(['Café de Flore']);
    fireEvent.change(screen.getByLabelText('Search places'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Show places from'), { target: { value: 'Want to go' } });
    expect(rowNames()).toEqual(['Aba', 'Monteverde', 'Kasama']);
    // Deselect the shown places, then pick one back.
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    fireEvent.click(screen.getByLabelText('Import Kasama'));
    fireEvent.change(screen.getByLabelText('Show places from'), { target: { value: 'all' } });

    // Options: notes off by default, links kept, "been there" off.
    await screen.findByTestId('import-google-options');
    expect((screen.getByLabelText('Bring my Google Maps notes along') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Keep each place's Google Maps link") as HTMLInputElement).checked).toBe(true);
    await screen.findByTestId('import-google-done');
    expect((screen.getByLabelText("I've been to the selected places") as HTMLInputElement).checked).toBe(false);
    expect(h.writes).toEqual([]);

    // Favorites' Café de Flore and Aba (its first copy), plus Kasama chosen by hand.
    const go = await screen.findByRole('button', { name: 'Import 3 items' });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(go);
    await screen.findByTestId('import-result');
    const saved = h.saveCustom.mock.calls.map((c) => [c[2].name, c[3]]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(saved).toEqual([
      ['Aba', { statusId: expect.stringMatching(/-want$/), typeIds: [] }],
      ['Café de Flore', { statusId: expect.stringMatching(/-want$/), typeIds: [] }],
      ['Kasama', { statusId: expect.stringMatching(/-want$/), typeIds: [] }],
    ]);
    expect(h.writeLink.mock.calls.map((c) => c[2]).sort()).toEqual([url('Aba', 1), url('Café de Flore', 4), url('Kasama', 3)].sort());
    expect(h.saveRestaurant).not.toHaveBeenCalled();
  });

  it('notes come along only when chosen; "been there" only when confirmed, with its status', async () => {
    renderSheet();
    choose(zipSync({ 'Takeout/Saved/Want to go.csv': strToU8(csv([['Aba', 'Rooftop', url('Aba', 1)]])) }), 'takeout.zip');
    await screen.findByTestId('import-review');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'List type' })).getByRole('radio', { name: /Restaurants/ }));
    fireEvent.click(await screen.findByLabelText('Bring my Google Maps notes along'));
    fireEvent.click(await screen.findByLabelText("I've been to the selected places"));
    fireEvent.change(screen.getByLabelText("Status for places you've been to"), { target: { value: 'preset:Been' } });
    const go = screen.getByRole('button', { name: 'Import 1 item' });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(go);
    await screen.findByTestId('import-result');
    expect(h.saveCustom.mock.calls[0][3]).toEqual({ statusId: expect.stringMatching(/-been$/), typeIds: [], notes: 'Rooftop' });
  });

  it('pasted links: documented Maps URLs are read; short links are explained, not guessed', async () => {
    renderSheet();
    fireEvent.change(screen.getByLabelText('Google Maps links'), { target: { value: 'https://maps.app.goo.gl/AbC123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review links' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Short share links/);
    fireEvent.change(screen.getByLabelText('Google Maps links'), { target: { value: `${url('Aba', 1)}\nhttps://maps.app.goo.gl/AbC123` } });
    fireEvent.click(screen.getByRole('button', { name: 'Review links' }));
    await screen.findByTestId('import-review');
    expect(rowNames()).toEqual(['Aba']);
    expect(screen.getByText(/1 line couldn’t be read/)).toBeTruthy();
  });

  it('switching to Apple Notes shows the CP12 paste flow unchanged', () => {
    renderSheet();
    fireEvent.click(screen.getByRole('radio', { name: 'Apple Notes' }));
    expect(screen.getByLabelText('Your list')).toBeTruthy();
    expect(screen.queryByTestId('google-import-input')).toBeNull();
  });

  it('CP27 correction: every place can be reviewed one by one - "Show more" past the first 300', async () => {
    const rows: [string, string, string][] = Array.from({ length: 320 }, (_, i) => [`Place ${String(i).padStart(3, '0')}`, '', url(`Place ${i}`)]);
    renderSheet();
    choose(zipSync({ 'Takeout/Saved/Big.csv': strToU8(csv(rows)) }), 'takeout.zip');
    await screen.findByTestId('import-review');
    expect(screen.getAllByTestId('import-row')).toHaveLength(300);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (20 more)' }));
    expect(screen.getAllByTestId('import-row')).toHaveLength(320);
    // The last one can be unticked on its own.
    fireEvent.click(screen.getByLabelText('Import Place 319'));
    expect(screen.getByText('319 of 320 selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  }, 30_000);

  it('CP27 correction: My Restaurants explains links aren\'t kept and what that means for renamed places', async () => {
    renderSheet();
    choose(zipSync({ 'Takeout/Saved/Want to go.csv': strToU8(csv([['Aba', '', url('Aba', 1)]])) }), 'takeout.zip');
    await screen.findByTestId('import-review');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'List type' })).getByRole('radio', { name: /Restaurants/ }));
    const destination = await screen.findByLabelText('Destination list') as HTMLSelectElement;
    await waitFor(() => expect([...destination.options].some((o) => o.value === 'restaurants')).toBe(true));
    fireEvent.change(destination, { target: { value: 'restaurants' } });
    const keep = await screen.findByLabelText("Keep each place's Google Maps link") as HTMLInputElement;
    expect(keep.disabled).toBe(true);
    expect(screen.getByText(/a place you’ve renamed in Afiyeat would be offered again/)).toBeTruthy();
  });

  it('CP27 correction: links that weren\'t kept are named in the result, with the reason', async () => {
    h.ensure.mockResolvedValue(false);
    renderSheet();
    choose(zipSync({ 'Takeout/Saved/Want to go.csv': strToU8(csv([['Aba', '', url('Aba', 1)]])) }), 'takeout.zip');
    await screen.findByTestId('import-review');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'List type' })).getByRole('radio', { name: /Restaurants/ }));
    const go = await screen.findByRole('button', { name: 'Import 1 item' });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(go);
    const problems = await screen.findByTestId('import-link-problems');
    expect(problems.textContent).toMatch(/1 imported without its Google Maps link/);
    expect(problems.textContent).toMatch(/Aba: this list’s “Google Maps” detail is hidden or can’t be added/);
  });
});

