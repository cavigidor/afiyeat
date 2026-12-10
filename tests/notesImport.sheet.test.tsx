/**
 * CP12 Import a list, end to end in the sheet: paste / file → review (preset suggested, not chosen;
 * destination; status mapping needing confirmation for ticked items; editable rows; duplicates) →
 * Import N items → progress → results with retry. Cancelling before Import writes nothing; signing out
 * or switching accounts forgets everything.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomList } from '@/components/lists/CreateListDialog';

const h = vi.hoisted(() => ({
  user: { id: 'me' } as { id: string } | null,
  dests: { custom: [] as unknown[], shared: [] as unknown[] },
  statuses: {} as Record<string, { id: string; name: string }[]>,
  existing: [] as { name: string; address: string | null }[],
  lists: {} as Record<string, unknown>,
  saveCustom: vi.fn(),
  saveRestaurant: vi.fn(),
  create: vi.fn(),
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
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => { filters.push([c, v]); return q; };
      q.order = () => q;
      // CP15: destination contents are read in pages.
      q.range = async (from: number, to: number) => ({ data: h.existing.slice(from, to + 1), error: null });
      q.limit = async () => ({ data: [], error: null });
      q.single = async () => {
        const id = filters.find(([c]) => c === 'id')?.[1] as string;
        return { data: h.lists[id] ?? null, error: h.lists[id] ? null : new Error('missing') };
      };
      q.insert = () => { h.writes.push(table); return { select: () => ({ single: async () => ({ data: null, error: null }) }) }; };
      q.update = () => { h.writes.push(table); return { eq: async () => ({ error: null }) }; };
      q.delete = () => { h.writes.push(table); return { eq: async () => ({ error: null }) }; };
      return q;
    },
  },
}));

import { ImportListSheet } from '@/components/lists/ImportListSheet';

const movies = (id: string): CustomList => ({
  id, name: 'Movie night', icon: '🎬', color: '#000', show_location: false, show_price: false, price_mode: 'dollar', show_rating: true,
  rating_mode: 'stars_5', show_notes: true, show_photos: false, status_todo_label: '', status_done_label: '',
});

let client: QueryClient;
function renderSheet(open = true) {
  const onOpenChange = vi.fn();
  const ui = (o: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ImportListSheet open={o} onOpenChange={onOpenChange} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const utils = render(ui(open));
  return { ...utils, onOpenChange, rerenderOpen: (o: boolean) => utils.rerender(ui(o)) };
}
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText('Your list'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
};
const NOTE = 'Movies to watch\n\n- [x] Interstellar\n- [ ] Dune\n- [ ] Arrival\n- Amélie 🎬';

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.user = { id: 'me' };
  h.dests = { custom: [], shared: [] };
  h.statuses = {};
  h.existing = [];
  h.lists = {};
  h.writes = [];
  h.saveCustom.mockResolvedValue({ status: 'saved', id: 'x', photos: { uploaded: 0, failed: 0 } });
  h.create.mockImplementation(async (_u: string, _p: unknown, name: string, o: { id: string }) => {
    h.lists[o.id] = { ...movies(o.id), name };
    h.statuses[o.id] = [{ id: `${o.id}-want`, name: 'Want to Watch' }, { id: `${o.id}-watched`, name: 'Watched' }];
    return { status: 'created', id: o.id, categoriesMissing: false, fields: 'none', categoryNames: [] };
  });
});

describe('input', () => {
  it('explains Apple Notes, offers Paste and a file, and says nothing leaves the phone', () => {
    renderSheet();
    expect(screen.getByText('Already have a list in Apple Notes? Bring it into Afiyeat.')).toBeTruthy();
    expect(screen.getByText(/Export as Markdown/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Paste/ })).toBeTruthy();
    expect(screen.getByLabelText('Choose a Markdown or text file').getAttribute('accept')).toContain('.md');
  });

  it('never reads the clipboard by itself; only when Paste is tapped', async () => {
    const readText = vi.fn(async () => '- Heat');
    Object.assign(navigator, { clipboard: { readText } });
    renderSheet();
    expect(readText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Paste/ }));
    await waitFor(() => expect((screen.getByLabelText('Your list') as HTMLTextAreaElement).value).toBe('- Heat'));
    expect(readText).toHaveBeenCalledTimes(1);
  });

  it('reads a .md file locally', async () => {
    renderSheet();
    const file = new File(['# Books\n\n1. Sapiens\n2. The Alchemist'], 'books.md', { type: 'text/markdown' });
    fireEvent.change(screen.getByLabelText('Choose a Markdown or text file'), { target: { files: [file] } });
    await waitFor(() => expect((screen.getByLabelText('Your list') as HTMLTextAreaElement).value).toContain('Sapiens'));
  });

  it('refuses other file types and empty text', async () => {
    renderSheet();
    fireEvent.change(screen.getByLabelText('Choose a Markdown or text file'), { target: { files: [new File(['x'], 'scan.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Choose a Markdown (.md) or text (.txt) file.');
    fireEvent.change(screen.getByLabelText('Your list'), { target: { value: '-\n*\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't find any items/);
  });
});

describe('review', () => {
  it('suggests the preset from the heading but doesn\'t choose it; import waits for a choice', async () => {
    renderSheet();
    paste(NOTE);
    const review = screen.getByTestId('import-review');
    expect(within(review).getByText(/looks like Movies/)).toBeTruthy();
    expect(within(review).getByRole('radio', { name: /Movies · suggested/ }).getAttribute('aria-checked')).toBe('false');
    expect((within(review).getByRole('button', { name: /Import 4 items/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId('import-row').map((r) => (within(r).getByRole('textbox') as HTMLInputElement).value)).toEqual(['Interstellar', 'Dune', 'Arrival', 'Amélie 🎬']);
  });

  it('a new list takes the heading as its name; ticked items stay wishlist unless the mapping is confirmed', async () => {
    renderSheet();
    paste(NOTE);
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    expect((screen.getByLabelText('New list name') as HTMLInputElement).value).toBe('Movies to watch');
    await screen.findByLabelText('Status for items');
    expect((screen.getByLabelText('Status for items') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Want to Watch');
    expect(screen.getByText('1 ticked item: mark as done')).toBeTruthy();
    expect((screen.getByLabelText('Mark ticked items as done') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Import 4 items' }));
    await screen.findByTestId('import-result');
    expect(h.create).toHaveBeenCalledWith('me', expect.objectContaining({ key: 'movies' }), 'Movies to watch', expect.objectContaining({ visibility: 'private' }));
    const statusesUsed = h.saveCustom.mock.calls.map((c) => [c[2].name, c[3].statusId]);
    expect(statusesUsed.every(([, s]) => String(s).endsWith('-want'))).toBe(true); // Interstellar too
  });

  it('confirmed mapping: ticked items go to the suggested done status', async () => {
    renderSheet();
    paste(NOTE);
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    fireEvent.click(screen.getByLabelText('Mark ticked items as done'));
    expect((screen.getByLabelText('Status for ticked items') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Watched');
    fireEvent.click(screen.getByRole('button', { name: 'Import 4 items' }));
    await screen.findByTestId('import-result');
    const byName = Object.fromEntries(h.saveCustom.mock.calls.map((c) => [c[2].name, c[3].statusId]));
    expect(byName.Interstellar).toMatch(/-watched$/);
    expect(byName.Dune).toMatch(/-want$/);
  });

  it('existing list with customised statuses and no clear done status: the person must pick one', async () => {
    h.dests = { custom: [{ kind: 'custom', key: 'custom:L1', label: 'Movie night', icon: '🎬', list: movies('L1') }], shared: [] };
    h.statuses = { L1: [{ id: 'later', name: 'Someday' }, { id: 'seen', name: 'Seen' }, { id: 'finished', name: 'Finished' }] };
    h.existing = [{ name: 'dune', address: null }];
    renderSheet();
    paste(NOTE);
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByRole('option', { name: 'Movie night' });
    fireEvent.change(screen.getByLabelText('Destination list'), { target: { value: 'custom:L1' } });
    await waitFor(() => expect((screen.getByLabelText('Status for items') as HTMLSelectElement).value).toBe('later'));
    // Dune is already there: flagged and skipped by default.
    const dune = screen.getAllByTestId('import-row')[1];
    await waitFor(() => expect(within(dune).getByText(/Already in this list · skipped/)).toBeTruthy());
    expect((within(dune).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText('Mark ticked items as done'));
    expect((screen.getByLabelText('Status for ticked items') as HTMLSelectElement).value).toBe('');
    expect((screen.getByRole('button', { name: 'Import 3 items' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Status for ticked items'), { target: { value: 'seen' } });
    expect((screen.getByRole('button', { name: 'Import 3 items' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('rows can be renamed, deselected and removed; the count follows', async () => {
    renderSheet();
    paste(NOTE);
    const rows = screen.getAllByTestId('import-row');
    fireEvent.change(within(rows[3]).getByRole('textbox'), { target: { value: 'Amélie (2001)' } });
    fireEvent.click(within(rows[2]).getByRole('checkbox'));
    fireEvent.click(within(rows[1]).getByRole('button', { name: /Remove line/ }));
    expect(screen.getAllByTestId('import-row')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Import 2 items' })).toBeTruthy();
  });

  it('cancelling before Import writes nothing at all', async () => {
    const { onOpenChange, rerenderOpen } = renderSheet();
    paste(NOTE);
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    rerenderOpen(false);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.saveCustom).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
  });
});

describe('CP15', () => {
  it('the title can be put back as an item', async () => {
    renderSheet();
    paste('Interstellar\n- Dune\n- Arrival');
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    expect(screen.getByRole('button', { name: 'Import 2 items' })).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('import-title-row')).getByRole('button', { name: 'Import it as an item too' }));
    expect(screen.queryByTestId('import-title-row')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import 3 items' }));
    await screen.findByTestId('import-result');
    expect(h.saveCustom.mock.calls.map((c) => c[2].name)).toEqual(['Interstellar', 'Dune', 'Arrival']);
  });

  it('Stop: says what it does and does not do; already-started saves are counted', async () => {
    const releases: (() => void)[] = [];
    h.saveCustom.mockImplementation((_u: string, _l: unknown, b: { name: string }) => new Promise((r) => { releases.push(() => r({ status: 'saved', id: b.name, photos: { uploaded: 0, failed: 0 } })); }));
    renderSheet();
    paste('- A1\n- A2\n- A3\n- A4\n- A5\n- A6');
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    fireEvent.click(screen.getByRole('button', { name: 'Import 6 items' }));
    const progress = await screen.findByTestId('import-progress');
    expect(progress.textContent).toMatch(/Stopping doesn’t remove items already imported, and items already being saved may still finish/);
    await waitFor(() => expect(releases.length).toBe(3)); // three on their way
    fireEvent.click(within(progress).getByRole('button', { name: 'Stop' }));
    await act(async () => { releases.splice(0).forEach((r) => r()); });
    const result = await screen.findByTestId('import-result');
    expect(result.textContent).toContain('3 imported');
    expect(result.textContent).toContain('3 not attempted');
    expect(result.textContent).toMatch(/nothing imported was removed/);
  });
});

describe('results and retry', () => {
  it('reports partial failure accurately and retries only the failed rows into the same new list', async () => {
    h.saveCustom.mockImplementation(async (_u: string, _l: unknown, b: { name: string }) =>
      b.name === 'Dune' ? { status: 'error', error: new Error('offline') } : { status: 'saved', id: b.name, photos: { uploaded: 0, failed: 0 } });
    renderSheet();
    paste(NOTE);
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    fireEvent.click(screen.getByRole('button', { name: 'Import 4 items' }));
    const result = await screen.findByTestId('import-result');
    expect(within(result).getByRole('heading', { name: 'Import incomplete' })).toBeTruthy();
    expect(result.textContent).toContain('3 imported');
    expect(result.textContent).toContain('1 failed');
    expect(result.textContent).not.toMatch(/Import complete/);
    h.saveCustom.mockClear();
    h.saveCustom.mockResolvedValue({ status: 'saved', id: 'y', photos: { uploaded: 0, failed: 0 } });
    fireEvent.click(within(result).getByRole('button', { name: 'Retry 1 item' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Import complete' })).toBeTruthy());
    expect(h.saveCustom.mock.calls.map((c) => c[2].name)).toEqual(['Dune']);
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it('repeated taps on Import start one run', async () => {
    let release!: () => void;
    h.saveCustom.mockImplementation(() => new Promise((r) => { release = () => r({ status: 'saved', id: 'z', photos: { uploaded: 0, failed: 0 } }); }));
    renderSheet();
    paste('- Heat');
    fireEvent.click(screen.getByRole('radio', { name: /Movies/ }));
    await screen.findByLabelText('Status for items');
    const btn = screen.getByRole('button', { name: 'Import 1 item' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await screen.findByTestId('import-progress');
    await act(async () => release());
    await screen.findByTestId('import-result');
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.saveCustom).toHaveBeenCalledTimes(1);
  });
});

describe('privacy', () => {
  it('signing out clears the pasted note and closes the sheet', async () => {
    const { onOpenChange, rerenderOpen } = renderSheet();
    paste(NOTE);
    h.user = null;
    rerenderOpen(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Interstellar')).toBeNull();
    expect(screen.queryByDisplayValue('Interstellar')).toBeNull();
  });

  it('another account sees an empty import, not the previous note', async () => {
    const { rerenderOpen } = renderSheet();
    paste(NOTE);
    h.user = { id: 'someone-else' };
    rerenderOpen(true);
    expect(screen.getByTestId('import-input')).toBeTruthy();
    expect((screen.getByLabelText('Your list') as HTMLTextAreaElement).value).toBe('');
  });

  it('nothing from the note is logged', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    h.saveCustom.mockResolvedValue({ status: 'error', error: new Error('offline') });
    renderSheet();
    paste('- Secret Supper Club');
    fireEvent.click(screen.getByRole('radio', { name: /Restaurants/ }));
    await screen.findByLabelText('Status for items');
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 item' }));
    await screen.findByTestId('import-result');
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain('Secret Supper Club');
  });
});
