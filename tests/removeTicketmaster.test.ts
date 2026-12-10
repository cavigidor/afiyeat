/**
 * CP1 (December 2026): Ticketmaster is removed from the app. Nothing in the
 * client may call the search-events edge function or mention Ticketmaster,
 * while the Concerts preset and manually added concerts/events keep working.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ from: vi.fn(), itemInsert: vi.fn(), invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: db.from, functions: { invoke: db.invoke }, storage: { from: () => ({}) } },
}));
vi.mock('@/lib/duplicateRestaurant', () => ({
  isDuplicateRestaurant: async () => false, isDuplicateCustomListItem: async () => false,
  isDuplicateSharedItem: async () => false,
}));

import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { saveCustomListItem } from '@/lib/listItemSave';
import type { CustomList } from '@/components/lists/CreateListDialog';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(tsx?|jsx?)$/.test(name) ? [path] : [];
  });
}

describe('CP1: Ticketmaster removed', () => {
  it('no app source calls search-events or mentions Ticketmaster', () => {
    const offenders = sourceFiles(join(process.cwd(), 'src')).filter((f) =>
      /ticketmaster|search-events/i.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('CP15: the search-events function is retained unchanged for older clients until retirement (not called by this app)', () => {
    // Keeping its source and config means no repo-driven deploy can remove it from older builds and the website.
    expect(readFileSync(join(process.cwd(), 'supabase/config.toml'), 'utf8')).toContain('[functions.search-events]');
    expect(readFileSync(join(process.cwd(), 'supabase/functions/search-events/index.ts'), 'utf8').length).toBeGreaterThan(0);
  });
});

describe('CP1: concerts and events stay manual', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.itemInsert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'concert-1' }, error: null }) }) });
    db.from.mockImplementation(() => ({ insert: db.itemInsert }));
  });

  it('keeps the Concerts preset', () => {
    expect([...V2_PRESETS, ...MORE_PRESETS].some((p) => p.label === 'Concerts')).toBe(true);
  });

  it('saves a manually entered concert to the list, with no Ticketmaster call', async () => {
    const concerts: CustomList = { id: 'concerts', name: 'Concerts', icon: '🎤', color: '#000', show_location: true,
      show_price: false, price_mode: 'dollar', show_rating: true, rating_mode: 'stars_5',
      show_notes: true, show_photos: false, status_todo_label: '', status_done_label: '' };
    const result = await saveCustomListItem('owner', concerts, { name: 'Phoebe Bridgers at the Salt Shed' },
      { statusId: 'want', typeIds: [], photos: [] });
    expect(result).toMatchObject({ status: 'saved', id: 'concert-1' });
    expect(db.from).toHaveBeenCalledWith('custom_list_items');
    expect(db.itemInsert).toHaveBeenCalledWith(expect.objectContaining({ name: 'Phoebe Bridgers at the Salt Shed', list_id: 'concerts' }));
    expect(db.invoke).not.toHaveBeenCalled();
  });
});
