// @vitest-environment node
//
// Hidden list-item values vs older app versions (db/proposals/keep_hidden_item_values.sql), on every
// repository migration. The "old app" update below is the exact payload shape of main 9baf34e's
// AddCustomListItemDialog (hidden columns written as NULL); the "new app" one is customListItemPayload's.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';
import { customListItemPayload } from '@/lib/listItemSave';

const SQL = readFileSync(new URL('../db/proposals/keep_hidden_item_values.sql', import.meta.url), 'utf8');
const ROLLBACK = readFileSync(new URL('../db/proposals/keep_hidden_item_values_rollback.sql', import.meta.url), 'utf8');
const OWNER = '74000000-0000-4000-8000-000000000001', STRANGER = '74000000-0000-4000-8000-000000000002';
const LIST = '74000000-0000-4000-8000-000000000010', ITEM = '74000000-0000-4000-8000-000000000020';

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const FULL = { notes: 'Ask for the window table', address: '1 Main St', latitude: 41.9, longitude: -87.6, apple_place_id: 'I1', price_level: 2, price_manual: 18.5, rating: 4, rating_manual: 8.5 };
const item = async () => (await q<typeof FULL>(`SELECT notes, address, latitude, longitude, apple_place_id, price_level, price_manual::float AS price_manual, rating, rating_manual::float AS rating_manual FROM custom_list_items WHERE id = $1`, [ITEM]))[0];
const setList = (over: Record<string, unknown>) => {
  const cols = Object.keys(over);
  return q(`UPDATE custom_lists SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [LIST, ...Object.values(over)]);
};
const update = (payload: Record<string, unknown>, who = OWNER) => {
  const cols = Object.keys(payload);
  return as(who, () => q(`UPDATE custom_list_items SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`, [ITEM, ...Object.values(payload)]));
};
/** What main 9baf34e's edit dialog sends: hidden and inactive fields as NULL. */
const oldAppEdit = (l: { show_location: boolean; show_price: boolean; price_mode: string; show_rating: boolean; rating_mode: string; show_notes: boolean }, v: Partial<typeof FULL>) => ({
  name: 'Edited name',
  ...(l.show_location ? { address: v.address, latitude: v.latitude, longitude: v.longitude, apple_place_id: v.apple_place_id } : { address: null, latitude: null, longitude: null, apple_place_id: null }),
  price_level: l.show_price && l.price_mode === 'dollar' ? v.price_level ?? null : null,
  price_manual: l.show_price && l.price_mode === 'manual' ? v.price_manual ?? null : null,
  rating: l.show_rating && l.rating_mode !== 'manual' ? v.rating ?? null : null,
  rating_manual: l.show_rating && l.rating_mode === 'manual' ? v.rating_manual ?? null : null,
  notes: l.show_notes ? v.notes ?? null : null,
});
const ALL_SHOWN = { show_location: true, show_price: true, price_mode: 'dollar', show_rating: true, rating_mode: 'stars_5', show_notes: true };

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [OWNER, STRANGER]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `h${u.slice(-2)}`]);
  }
  await q(`INSERT INTO custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'Dinner spots', '🍽️')`, [LIST, OWNER]);
  await q(`INSERT INTO custom_list_items (id, list_id, user_id, name) VALUES ($1, $2, $3, 'Spot')`, [ITEM, LIST, OWNER]);
}, 180_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await setList(ALL_SHOWN);
  await q(`UPDATE custom_list_items SET notes = $2, address = $3, latitude = $4, longitude = $5, apple_place_id = $6, price_level = $7, price_manual = $8, rating = $9, rating_manual = $10 WHERE id = $1`,
    [ITEM, FULL.notes, FULL.address, FULL.latitude, FULL.longitude, FULL.apple_place_id, FULL.price_level, FULL.price_manual, FULL.rating, FULL.rating_manual]);
});

describe('today (no guard): the old app erases hidden values', () => {
  it('reproduces the data loss', async () => {
    const hidden = { ...ALL_SHOWN, show_notes: false, show_location: false };
    await setList(hidden);
    await update(oldAppEdit(hidden, FULL));
    const after = await item();
    expect(after.notes).toBeNull();
    expect(after.address).toBeNull();
  });

  it('the new app does not (it leaves hidden columns out)', async () => {
    const hidden = { ...ALL_SHOWN, show_notes: false, show_location: false };
    await setList(hidden);
    const payload = customListItemPayload(hidden as never, { apple_place_id: null, address: null, latitude: null, longitude: null }, 'Edited', { statusId: null, typeIds: [], rating: 5 });
    delete (payload as Record<string, unknown>).status_id;
    await update(payload);
    expect(await item()).toMatchObject({ notes: FULL.notes, address: FULL.address, rating: 5 });
  });
});

describe('with the guard', () => {
  beforeAll(async () => { await db.exec(SQL); await db.exec(SQL); });

  it('an old-app edit keeps hidden Notes, location, price and rating, and inactive price/rating styles', async () => {
    const hidden = { show_location: false, show_price: false, price_mode: 'dollar', show_rating: false, rating_mode: 'stars_5', show_notes: false };
    await setList(hidden);
    await update(oldAppEdit(hidden, FULL));
    expect(await item()).toEqual(FULL);
    expect((await q<{ name: string }>(`SELECT name FROM custom_list_items WHERE id = $1`, [ITEM]))[0].name).toBe('Edited name');
  });

  it('keeps the inactive style when only the mode differs (stars shown -> 1-10 manual value kept)', async () => {
    await update(oldAppEdit(ALL_SHOWN, { ...FULL, rating: 3 }));
    expect(await item()).toMatchObject({ rating: 3, rating_manual: FULL.rating_manual, price_level: FULL.price_level, price_manual: FULL.price_manual });
  });

  it('visible fields can still be cleared on purpose, by any app version', async () => {
    await update(oldAppEdit(ALL_SHOWN, { ...FULL, notes: undefined, address: undefined, latitude: undefined, longitude: undefined, apple_place_id: undefined, price_level: undefined, rating: undefined }));
    expect(await item()).toMatchObject({ notes: null, address: null, price_level: null, rating: null });
  });

  it('a hidden value can still be changed to another value', async () => {
    await setList({ show_notes: false });
    await update({ notes: 'New note' });
    expect((await item()).notes).toBe('New note');
  });

  it('changes nothing for unrelated updates and stays inside row-level security', async () => {
    await setList({ show_notes: false });
    await update({ status_id: null });
    expect(await item()).toEqual(FULL);
    expect(await update({ notes: null }, STRANGER)).toEqual([]);
    expect((await item()).notes).toBe(FULL.notes);
  });

  it('rolls back cleanly', async () => {
    await db.exec(ROLLBACK);
    await setList({ show_notes: false });
    await update({ notes: null });
    expect((await item()).notes).toBeNull();
    await db.exec(SQL);
  });
});
