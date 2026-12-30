// My Restaurants Cuisine in the app (CP9): Edit and Add item save it owner-only, beside - never inside -
// the restaurant row; the visit date and the rest of the edit are unchanged; no table, no field.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const db = vi.hoisted(() => ({
  writes: [] as { table: string; op: string; payload: unknown }[],
  cuisine: null as string | null,
  missing: false,
  failWrite: false,
}));
vi.mock('@/integrations/supabase/client', () => {
  const missingErr = { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.restaurant_owner_values'" }, status: 404 };
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const done = Promise.resolve({ data: [], error: null });
    for (const m of ['select', 'eq', 'in', 'order', 'limit', 'neq', 'is', 'match']) q[m] = () => q;
    q.then = done.then.bind(done);
    q.maybeSingle = async () => {
      if (table !== 'restaurant_owner_values') return { data: null, error: null };
      if (db.missing) return missingErr;
      return { data: db.cuisine ? { values: { c_cuisine: db.cuisine } } : null, error: null };
    };
    q.single = async () => ({ data: { id: 'new-r', apple_place_id: null }, error: null });
    q.update = (payload: unknown) => {
      db.writes.push({ table, op: 'update', payload });
      return { eq: async () => ({ data: null, error: null }) };
    };
    q.insert = (payload: unknown) => {
      db.writes.push({ table, op: 'insert', payload });
      return q;
    };
    q.upsert = async (payload: unknown) => {
      db.writes.push({ table, op: 'upsert', payload });
      return db.failWrite ? { error: { code: '500', message: 'nope' } } : { error: null };
    };
    q.delete = () => ({ eq: async (_c: string, v: string) => { db.writes.push({ table, op: 'delete', payload: v }); return { error: null }; } });
    return q;
  };
  return {
    supabase: {
      from: (t: string) => chain(t),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async () => ({ data: null, error: null }) }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
      rpc: async () => ({ data: null, error: null }),
    },
  };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/restaurants/ImageUploadSection', () => ({ ImageUploadSection: () => null }));
vi.mock('@/lib/duplicateRestaurant', () => ({ isDuplicateRestaurant: async () => false }));

import { EditRestaurantDialog } from '@/components/restaurants/EditRestaurantDialog';
import { saveRestaurant } from '@/lib/listItemSave';

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const dialog = () => wrap(
  <EditRestaurantDialog
    open
    onOpenChange={() => {}}
    onSuccess={() => {}}
    folders={[]}
    restaurant={{ id: 'r1', name: 'Som Tam', status: 'went_to', notes: 'hidden gem', rating: 9, price_level: 2, folder_ids: [], images: [] }}
  />,
);
// CP15.1: Cuisine is a page of the compact editor; Save is in the header of the main screen.
const save = () => {
  const done = screen.queryByRole('button', { name: 'Done' });
  if (done) fireEvent.click(done);
  fireEvent.click(screen.getByTestId('editor-save'));
};
const openCuisine = async () => fireEvent.click(await screen.findByTestId('row-cuisine'));
// CP26: Cuisine is chosen with the geographic selector: open it, search, pick a place.
const chooseCuisine = async (query: string, option: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name: /^(Choose cuisine|Cuisine: .*Change)$/ }));
  fireEvent.change(await screen.findByTestId('geo-search'), { target: { value: query } });
  const picker = await screen.findByTestId('geo-results');
  fireEvent.click((await within(picker).findAllByRole('button', { name: option }))[0]);
};

beforeEach(() => {
  db.writes.length = 0;
  db.cuisine = null;
  db.missing = false;
  db.failWrite = false;
  vi.clearAllMocks();
});

describe('Edit My Restaurants place: Cuisine', () => {
  it('shows the saved cuisine and saves a change owner-only, keeping the visit date and the row as before', async () => {
    db.cuisine = 'Thai';
    dialog();
    expect((await screen.findByTestId('row-cuisine')).textContent).toContain('Thai');
    await openCuisine();
    expect(await screen.findByRole('button', { name: 'Cuisine: Thai. Change' })).toBeTruthy();
    await chooseCuisine('Lao', /^Laos/);
    save();
    await waitFor(() => expect(db.writes.find((w) => w.op === 'upsert')).toBeTruthy());
    const row = db.writes.find((w) => w.table === 'restaurants')!.payload as Record<string, unknown>;
    expect('visited_at' in row).toBe(false);
    expect(row).not.toHaveProperty('cuisine');
    expect(row.notes).toBe('hidden gem');
    expect(db.writes.find((w) => w.op === 'upsert')).toEqual({
      table: 'restaurant_owner_values', op: 'upsert', payload: { restaurant_id: 'r1', user_id: 'user-1', values: { c_cuisine: 'Laos' } },
    });
  });

  it('is optional: leaving it untouched writes nothing extra; clearing it removes it', async () => {
    db.cuisine = 'Thai';
    const view = dialog();
    await waitFor(() => expect(screen.getByTestId('row-cuisine').textContent).toContain('Thai'));
    save();
    await waitFor(() => expect(db.writes.filter((w) => w.table === 'restaurants')).toHaveLength(1));
    expect(db.writes.filter((w) => w.table === 'restaurant_owner_values')).toEqual([]);
    view.unmount();
    db.writes.length = 0;
    dialog();
    await waitFor(() => expect(screen.getByTestId('row-cuisine').textContent).toContain('Thai'));
    await openCuisine();
    fireEvent.click(await screen.findByRole('button', { name: 'Clear cuisine' }));
    save();
    await waitFor(() => expect(db.writes).toContainEqual({ table: 'restaurant_owner_values', op: 'delete', payload: 'r1' }));
  });

  it("a cuisine that can't be saved warns, but the restaurant edit still saved", async () => {
    db.failWrite = true;
    dialog();
    await openCuisine();
    await chooseCuisine('Thai', /^Thailand/);
    save();
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(db.writes.filter((w) => w.table === 'restaurants')).toHaveLength(1);
  });

  it('where the table does not exist, no Cuisine field and no extra writes', async () => {
    db.missing = true;
    dialog();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('row-cuisine')).toBeNull();
    save();
    await waitFor(() => expect(db.writes.filter((w) => w.table === 'restaurants')).toHaveLength(1));
    expect(db.writes.filter((w) => w.table === 'restaurant_owner_values')).toEqual([]);
  });
});

describe('Adding to My Restaurants with a Cuisine', () => {
  it('saves the place, then its cuisine; blank cuisine writes nothing', async () => {
    const r = await saveRestaurant('user-1', { name: 'Som Tam' }, { status: 'went_to', folderIds: [], cuisine: ' Thai ' });
    expect(r).toMatchObject({ status: 'saved', id: 'new-r' });
    expect(r).not.toHaveProperty('detailsFailed');
    const insert = db.writes.find((w) => w.op === 'insert')!.payload as Record<string, unknown>;
    expect(insert).not.toHaveProperty('cuisine');
    expect(db.writes.find((w) => w.op === 'upsert')!.payload).toEqual({ restaurant_id: 'new-r', user_id: 'user-1', values: { c_cuisine: 'Thai' } });
    db.writes.length = 0;
    await saveRestaurant('user-1', { name: 'Plain' }, { status: 'to_go', folderIds: [], cuisine: '' });
    expect(db.writes.filter((w) => w.table === 'restaurant_owner_values')).toEqual([]);
  });

  it('reports a cuisine that could not be saved without failing the save', async () => {
    db.failWrite = true;
    const r = await saveRestaurant('user-1', { name: 'Som Tam' }, { status: 'went_to', folderIds: [], cuisine: 'Thai' });
    expect(r).toMatchObject({ status: 'saved', detailsFailed: true });
  });
});
