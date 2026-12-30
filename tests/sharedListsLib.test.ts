/**
 * CP15.1: the shared-list helpers - which columns a status change writes, which fields an add/edit writes
 * (hidden ones are left alone), and Quick Save into a shared list using its own settings.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ fetchShared: vi.fn(), saveShared: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/sharedLists', async (orig) => ({ ...await orig<typeof import('@/lib/sharedLists')>(), fetchSharedList: h.fetchShared }));
vi.mock('@/lib/listItemSave', async (orig) => ({ ...await orig<typeof import('@/lib/listItemSave')>(), saveSharedListItem: h.saveShared }));

import { LEGACY_STATUSES, statusColumns, type SharedList, type SharedStatus } from '@/lib/sharedLists';
import { sharedListItemPayload } from '@/lib/listItemSave';
import { compatibleDestinations, quickSave } from '@/lib/quickSave';
import type { AddDestination } from '@/lib/addDestinations';

const base = {
  id: 'L', name: 'Date nights', icon: '🍽️', color: '#E91E63', kind: 'shared', user_a: 'me', user_b: 'alex', v2: true,
  show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'scale_10', show_notes: true, show_photos: false,
  status_todo_label: 'To Go', status_done_label: 'Been There',
} as SharedList;
const statuses: SharedStatus[] = [
  { id: 'w', name: 'Maybe', sort_order: 0, meaning: 'wish' },
  { id: 'd', name: 'Loved it', sort_order: 1, meaning: 'done' },
  { id: 'o', name: 'Closed', sort_order: 2, meaning: 'other' },
];
const loc = { apple_place_id: 'A1', address: null, latitude: null, longitude: null };

describe('statusColumns: label vs meaning', () => {
  it('a renamed status still writes by its meaning', () => {
    expect(statusColumns(base, statuses, 'd', null)).toMatchObject({ status_id: 'd', status: 'went_to', visited_at: expect.any(String) });
    expect(statusColumns(base, statuses, 'w', null)).toEqual({ status_id: 'w', status: 'to_go' });
    expect(statusColumns(base, statuses, 'o', null)).toEqual({ status_id: 'o', status: 'to_go' });
  });
  it('never replaces or clears an existing visit date', () => {
    expect(statusColumns(base, statuses, 'd', { visited_at: '2026-01-01', status_legacy: 'went_to' })).toEqual({ status_id: 'd', status: 'went_to' });
    expect(statusColumns(base, statuses, 'w', { visited_at: '2026-01-01', status_legacy: 'went_to' })).toEqual({ status_id: 'w', status: 'to_go' });
  });
  it('an older backend writes only the legacy column', () => {
    const old = { ...base, v2: false };
    expect(statusColumns(old, LEGACY_STATUSES, LEGACY_STATUSES[1].id, null)).toMatchObject({ status: 'went_to' });
    expect(statusColumns(old, LEGACY_STATUSES, LEGACY_STATUSES[1].id, null)).not.toHaveProperty('status_id');
  });
});

describe('sharedListItemPayload: only shown fields', () => {
  it('leaves hidden fields out entirely, so their saved values stay', () => {
    const hidden = { ...base, show_price: false, show_rating: false, show_notes: false, show_location: false };
    const p = sharedListItemPayload(hidden, statuses, loc, ' Pasta ', { priceLevel: 2, rating: 9, notes: 'x', typeIds: ['c'] });
    expect(p).toEqual({ name: 'Pasta', type_ids: ['c'] });
  });
  it('writes shown fields, and categories only on a V2 backend', () => {
    expect(sharedListItemPayload(base, statuses, loc, 'Pasta', { priceLevel: null, rating: 0, notes: '  ', typeIds: [] }))
      .toEqual({ name: 'Pasta', ...loc, type_ids: [], price_level: null, rating: 0, notes: null });
    expect(sharedListItemPayload({ ...base, v2: false }, LEGACY_STATUSES, loc, 'Pasta', { typeIds: ['c'] })).not.toHaveProperty('type_ids');
  });
  it('never includes who added it or which list it is on', () => {
    const p = sharedListItemPayload(base, statuses, loc, 'Pasta', { statusId: 'w' });
    expect(p).not.toHaveProperty('added_by');
    expect(p).not.toHaveProperty('list_id');
  });
});

describe('Quick Save into a shared list', () => {
  const dest: AddDestination = { kind: 'shared', key: 'shared:L', label: 'Date nights', icon: '🍽️', listId: 'L', partnerName: 'Alex' };
  const thing = { name: 'Osteria', address: '1 Main', latitude: 1, longitude: 2, appleId: 'A1', category: 'Restaurant' };
  beforeEach(() => {
    h.fetchShared.mockReset();
    h.saveShared.mockReset().mockResolvedValue({ status: 'saved', id: 'n', photos: { uploaded: 0, failed: 0 } });
  });

  it('starts in the list\'s first "want to" status and passes its settings', async () => {
    h.fetchShared.mockResolvedValue({ list: base, statuses, types: [] });
    await quickSave('me', dest, thing as never, null);
    expect(h.saveShared).toHaveBeenCalledWith('me', base, expect.objectContaining({ name: 'Osteria' }), { statusId: 'w', typeIds: [] }, statuses);
  });

  it('falls back to To Go (mapped by the database) when the settings can\'t be read', async () => {
    h.fetchShared.mockRejectedValue(new Error('offline'));
    await quickSave('me', dest, thing as never, null);
    expect(h.saveShared).toHaveBeenCalledWith('me', 'L', expect.anything(), { status: 'to_go' });
  });

  it('a shared list fits an item by its own icon', () => {
    const all = { custom: [], shared: [dest, { ...dest, key: 'shared:B', icon: '📚', listId: 'B' }, { ...dest, key: 'shared:Old', icon: '👥', listId: 'Old' }] };
    expect(compatibleDestinations(all, 'restaurants', []).map((d) => d.key)).toEqual(['restaurants', 'shared:L']);
  });
});
