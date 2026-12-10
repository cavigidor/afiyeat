/**
 * CP15.1: the compact add/edit editor shared by every list - subpages keep what was typed, Cancel asks
 * before throwing changes away (and writes nothing), the name is checked in place, a failed save keeps
 * everything and Try again works, and an optional editor that was never opened changes nothing.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomList } from '@/components/lists/CreateListDialog';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';

const h = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[], fail: 0 }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      update: (payload: Record<string, unknown>) => ({
        eq: async () => {
          h.updates.push(payload);
          if (h.fail > 0) { h.fail--; return { error: { message: 'network' } }; }
          return { error: null };
        },
      }),
      delete: () => ({ in: async () => ({ error: null }) }),
    }),
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/contentFilter', () => ({ blockedByContentFilter: () => false }));
vi.mock('@/hooks/usePlaceAutocomplete', () => ({ usePlaceAutocomplete: () => ({
  searchQuery: '', setSearchQuery: vi.fn(), searchResults: [], searching: false,
  setShowResults: vi.fn(), noResults: false, dropdownVisible: false, selectPlace: vi.fn(), resetSearch: vi.fn(),
}) }));

const { AddCustomListItemDialog } = await import('@/components/lists/AddCustomListItemDialog');

const list: CustomList = {
  id: 'L', name: 'Coffee Shops', icon: '☕', color: '#000', show_location: true, show_price: true, price_mode: 'dollar',
  show_rating: true, rating_mode: 'scale_10', show_notes: true, show_photos: true, status_todo_label: '', status_done_label: '',
};
const statuses = [{ id: 'a', name: 'Want to Go', sort_order: 0 }, { id: 'b', name: 'Been', sort_order: 1 }];
const item: CustomListItem = {
  id: 'i1', list_id: 'L', name: 'Sawada', address: '112 N Green St', latitude: 1, longitude: 2, price_level: 2, price_manual: null,
  rating: 8, rating_manual: null, notes: 'Military latte', status_id: 'b', type_id: null, type_ids: [], images: [],
};

function edit(onOpenChange = vi.fn(), onSuccess = vi.fn()) {
  render(<AddCustomListItemDialog open onOpenChange={onOpenChange} list={list} statuses={statuses} onSuccess={onSuccess} editItem={item} />);
  return { onOpenChange, onSuccess };
}
const save = () => fireEvent.click(screen.getByTestId('editor-save'));

beforeEach(() => { h.updates = []; h.fail = 0; });

describe('the compact editor', () => {
  it('shows the main fields on one screen with Save in the header', () => {
    edit();
    const editor = screen.getByTestId('compact-editor');
    expect(within(editor).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(editor).getByTestId('editor-save').textContent).toBe('Save');
    expect(within(editor).getByRole('radio', { name: 'Been' }).getAttribute('aria-checked')).toBe('true');
    expect(within(editor).getByRole('radio', { name: /^\$\$ / }).getAttribute('aria-checked')).toBe('true');
    expect(within(editor).getByRole('button', { name: 'Rating: 8/10. Tap to clear' })).toBeTruthy();
    expect(within(editor).getByTestId('row-notes').textContent).toContain('Military latte');
    expect(within(editor).getByTestId('row-location').textContent).toContain('112 N Green St');
  });

  it('an untouched edit saves every value as it was - nothing cleared because a page was never opened', async () => {
    edit();
    save();
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.updates[0]).toMatchObject({ name: 'Sawada', status_id: 'b', price_level: 2, rating: 8, notes: 'Military latte', address: '112 N Green St' });
  });

  it('a subpage keeps what was typed when going back, and it is saved', async () => {
    edit();
    fireEvent.click(screen.getByTestId('row-notes'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Ask for the oat milk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByTestId('row-notes').textContent).toContain('Ask for the oat milk');
    fireEvent.click(screen.getByTestId('row-location'));
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('112 N Green St');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    save();
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.updates[0].notes).toBe('Ask for the oat milk');
  });

  it('Cancel with nothing changed closes at once and writes nothing', () => {
    const { onOpenChange } = edit();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Discard changes?')).toBeNull();
    expect(h.updates).toEqual([]);
  });

  it('Cancel after a change asks first; Keep editing keeps it, Discard closes without writing', async () => {
    const { onOpenChange } = edit();
    fireEvent.click(screen.getByRole('radio', { name: 'Want to Go' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: 'Want to Go' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(h.updates).toEqual([]);
  });

  it('an empty name is pointed out next to the field, and nothing is saved', () => {
    edit();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  ' } });
    save();
    expect(screen.getByText('Add a name')).toBeTruthy();
    expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true');
    expect(h.updates).toEqual([]);
  });

  it('a failed save keeps everything, says so in place, and Try again saves', async () => {
    h.fail = 1;
    const { onOpenChange, onSuccess } = edit();
    fireEvent.click(screen.getByRole('button', { name: 'Raise rating' }));
    save();
    expect(await screen.findByText(/Couldn’t save your changes/)).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Rating: 9/10. Tap to clear' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(h.updates.at(-1)).toMatchObject({ rating: 9 });
  });

  it('price: tapping the chosen level again clears it; rating: tapping the value clears it', async () => {
    edit();
    fireEvent.click(screen.getByRole('radio', { name: /^\$\$ / }));
    fireEvent.click(screen.getByRole('button', { name: 'Rating: 8/10. Tap to clear' }));
    save();
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.updates[0]).toMatchObject({ price_level: null, rating: null });
  });

  it('a field the list hides is not shown and not written', async () => {
    render(<AddCustomListItemDialog open onOpenChange={vi.fn()} list={{ ...list, show_notes: false, show_price: false }} statuses={statuses} onSuccess={vi.fn()} editItem={item} />);
    expect(screen.queryByTestId('row-notes')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Price' })).toBeNull();
    save();
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.updates[0]).not.toHaveProperty('notes');
    expect(h.updates[0]).not.toHaveProperty('price_level');
  });

  it('photos: the 5-photo limit is shown on the photos page; older photos above it are kept', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, image_url: `custom-list-images/owner/i1/${i}.jpg` }));
    render(<AddCustomListItemDialog open onOpenChange={vi.fn()} list={list} statuses={statuses} onSuccess={vi.fn()} editItem={{ ...item, images: many }} />);
    expect(screen.getByTestId('row-photos').textContent).toContain('6 photos');
    fireEvent.click(screen.getByTestId('row-photos'));
    expect(screen.getByText('6 of 5 photos')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(6);
  });
});
