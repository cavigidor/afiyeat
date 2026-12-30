/**
 * CP2 (December 2026): lists are created from a preset only. There is no
 * blank list any more, an old "new list" link opens the preset picker, and
 * lists made before presets keep working: they open, can be renamed and
 * reconfigured, and still take new items.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), update: vi.fn(), lists: [] as unknown[] }));

// Any query resolves to an empty result unless a test sets lists/insert/update.
function chain(table: string): unknown {
  const result = () => ({ data: table === 'custom_lists' ? h.lists : [], error: null, count: 0 });
  const proxy: unknown = new Proxy(() => {}, {
    get: (_t, prop) => {
      if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
      if (prop === 'insert') return h.insert;
      if (prop === 'update') return h.update;
      return () => proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (t: string) => { h.from(t); return chain(t); },
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({}) },
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner' }, loading: false }) }));
vi.mock('@/hooks/useMyShareIdentity', () => ({ useMyShareIdentity: () => ({ referralCode: null, isPrivate: false }) }));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [] }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/components/lists/AddItemDialog', () => ({ AddItemDialog: () => null }));
vi.mock('@/components/discovery/CommunityListsBrowser', () => ({ CommunityListsBrowser: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/listCreate', () => ({ createListFromPreset: vi.fn(), savePresetFields: vi.fn() }));
vi.mock('@/lib/itemDetails', () => ({ detailsAvailable: vi.fn(async () => true) }));
vi.mock('@/lib/duplicateRestaurant', () => ({
  isDuplicateRestaurant: async () => false, isDuplicateCustomListItem: async () => false,
  isDuplicateSharedItem: async () => false,
}));

import { NewListSheet } from '@/components/lists/v2/NewListSheet';
import { CreateListDialog, type CustomList } from '@/components/lists/CreateListDialog';
import { createListFromPreset } from '@/lib/listCreate';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { saveCustomListItem } from '@/lib/listItemSave';
import MyLists from '@/pages/MyLists';

function wrap(ui: ReactNode, path = '/') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** A list made before presets: generic icon, To Do / Done, every field on. */
const LEGACY: CustomList = {
  id: 'legacy-1', name: 'Things to try', icon: '📋', color: '#6b7280', show_location: true, show_price: true,
  price_mode: 'dollar', show_rating: false, rating_mode: 'scale_10', show_notes: true, show_photos: true,
  visibility: 'profile', status_todo_label: 'To Do', status_done_label: 'Done',
};

beforeEach(() => {
  vi.clearAllMocks();
  h.lists = [];
  h.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'item-1' }, error: null }) }) });
  h.update.mockReturnValue({ eq: async () => ({ error: null }) });
});

describe('creating a list', () => {
  it('the New list sheet offers presets and a shared list, never a blank list', async () => {
    wrap(<NewListSheet open onOpenChange={vi.fn()} existingNames={[]} onSharedList={vi.fn()} />);
    expect(screen.queryByText(/blank list/i)).toBeNull();
    expect(screen.queryByText(/custom list/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Restaurants' })).toBeTruthy();
    expect(screen.getByText('Shared list with a friend')).toBeTruthy();
  });

  const ALL = [...V2_PRESETS.map((p) => [p.label, false] as const), ...MORE_PRESETS.map((p) => [p.label, true] as const)];
  it.each(ALL)('%s can still be created, under the name the person types', async (label, more) => {
    vi.mocked(createListFromPreset).mockResolvedValue({ status: 'created', id: 'new', categoriesMissing: false, fields: 'saved' } as never);
    wrap(<NewListSheet open onOpenChange={vi.fn()} existingNames={[]} onSharedList={vi.fn()} />);
    if (more) await userEvent.click(screen.getByRole('button', { name: 'More presets' }));
    await userEvent.click(screen.getByRole('button', { name: label }));
    const name = screen.getByLabelText('List name');
    await userEvent.clear(name);
    await userEvent.type(name, `My ${label}`);
    await userEvent.click(screen.getByRole('button', { name: 'Create list' }));
    const call = vi.mocked(createListFromPreset).mock.calls[0];
    expect(call[1].label).toBe(label);
    expect(call[2]).toBe(`My ${label}`);
  });

  it('the settings dialog can no longer create a list on its own', () => {
    const { container } = wrap(<CreateListDialog open onOpenChange={vi.fn()} onSuccess={vi.fn()} editList={null} />);
    expect(container.textContent).toBe('');
    expect(screen.queryByText('Create New List')).toBeNull();
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('?create=1 on Lists opens the preset picker, and /my-lists/new redirects there', async () => {
    wrap(<MyLists />, '/my-lists?create=1');
    expect(await screen.findByText('Pick a starting point. Everything can be changed later.')).toBeTruthy();
    const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(app).toMatch(/path="\/my-lists\/new" element={<Navigate to="\/my-lists\?create=1" replace \/>}/);
  });
});

describe('opening on a preset (CP3: Explore\'s "Add a wine" with no Wines list yet)', () => {
  it('?create=<preset key> opens the sheet straight on that preset', async () => {
    wrap(<MyLists />, '/my-lists?create=wines');
    expect(await screen.findByLabelText('List name')).toBeTruthy();
    expect((screen.getByLabelText('List name') as HTMLInputElement).value).toBe('Wines');
    expect(screen.queryByText(/blank list/i)).toBeNull();
  });
});

describe('lists made before presets', () => {
  it('still show on Lists', async () => {
    h.lists = [LEGACY];
    wrap(<MyLists />, '/my-lists');
    expect(await screen.findByText('Things to try')).toBeTruthy();
  });

  it('can be renamed and reconfigured from List Settings (an update, never a new list)', async () => {
    wrap(<CreateListDialog open onOpenChange={vi.fn()} onSuccess={vi.fn()} editList={LEGACY} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('List Settings')).toBeTruthy();
    fireEvent.change(within(dialog).getByPlaceholderText(/Movies, Beers/), { target: { value: 'Weekend ideas' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'Weekend ideas', show_price: true })));
    expect(h.from).toHaveBeenCalledWith('custom_lists');
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('still take new items', async () => {
    const result = await saveCustomListItem('owner', LEGACY, { name: 'Pottery class' }, { statusId: 'todo', typeIds: [], photos: [] });
    expect(result).toMatchObject({ status: 'saved', id: 'item-1' });
    expect(h.from).toHaveBeenCalledWith('custom_list_items');
    expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ list_id: 'legacy-1', name: 'Pottery class' }));
  });
});
