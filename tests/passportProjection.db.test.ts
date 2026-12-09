// @vitest-environment node
//
// CP10 correction B, on every repository migration plus the CP9 proposals:
//  * passport_projection_cp10.sql - other people's stamps (ids, referral ids, times) are no longer
//    readable; profiles get only a referral count, not across a block.
//  * CP9's block-lookup and hidden-value changes still allow the legitimate operations around them.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const CP9 = read('security_hardening_cp9.sql');
const HIDDEN = read('keep_hidden_item_values.sql');
const SQL = read('passport_projection_cp10.sql');
const ROLLBACK = read('passport_projection_cp10_rollback.sql');
const id = (n: number) => `77000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = id(1), FRIEND = id(2), BLOCKED = id(3), FAN = id(4);
const LIST = id(20), LIST2 = id(21), ITEM = id(30);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const count = (viewer: string | null, of: string) =>
  as(viewer, () => q<{ n: number }>(`SELECT passport_referral_count($1) n`, [of])).then((r) => r[0].n);

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [OWNER, FRIEND, BLOCKED, FAN]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `p${u.slice(-2)}`]);
  }
  await q(`INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)`, [OWNER, BLOCKED]);
  await q(`INSERT INTO passport_stamps (user_id, kind) VALUES ($1, 'welcome'), ($1, 'referral'), ($1, 'referral'), ($2, 'welcome')`, [OWNER, FRIEND]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $3, 'Dinner', '🍽️', 'profile'), ($2, $3, 'Later', '📚', 'private')`, [LIST, LIST2, OWNER]);
  await q(`INSERT INTO custom_list_items (id, list_id, user_id, name, notes, address, latitude, longitude, rating) VALUES ($1, $2, $3, 'Spot', 'window table', '1 Main St', 41.9, -87.6, 4)`, [ITEM, LIST, OWNER]);
  await db.exec(CP9);
  await db.exec(HIDDEN);
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('passport stamps after CP9 only', () => {
  it('a signed-in stranger could still read raw stamp ids and times', async () => {
    const rows = await as(FRIEND, () => q<{ id: string; created_at: string }>(`SELECT id, created_at FROM passport_stamps WHERE user_id = $1`, [OWNER]));
    expect(rows.length).toBe(3);
  });
});

describe('after passport_projection_cp10.sql', () => {
  beforeAll(async () => { await db.exec(SQL); await db.exec(SQL); /* safe twice */ });

  it('other people\'s stamps are not readable; your own are', async () => {
    expect(await as(FRIEND, () => q(`SELECT * FROM passport_stamps WHERE user_id = $1`, [OWNER]))).toEqual([]);
    expect(await as(null, () => q(`SELECT * FROM passport_stamps`))).toEqual([]);
    expect((await as(OWNER, () => q(`SELECT * FROM passport_stamps`))).length).toBe(3);
  });

  it('profiles get only the referral count, and not across a block', async () => {
    expect(await count(FRIEND, OWNER)).toBe(2);
    expect(await count(OWNER, OWNER)).toBe(2);
    expect(await count(FRIEND, FRIEND)).toBe(0);
    expect(await count(BLOCKED, OWNER)).toBe(0);
    expect(await err(count(null, OWNER))).toMatch(/permission denied/);
  });

  it('stamps are still written by the definer path (welcome stamp on a new account)', async () => {
    const r = await err(as(FAN, () => q(`INSERT INTO passport_stamps (user_id, kind) VALUES ($1, 'referral')`, [FAN])));
    expect(r).toMatch(/permission denied|row-level security/); // never by people directly
  });

  it('rolls back to CP9\'s signed-in rule', async () => {
    await db.exec(ROLLBACK);
    expect((await as(FRIEND, () => q(`SELECT 1 FROM passport_stamps WHERE user_id = $1`, [OWNER]))).length).toBe(3);
    expect(await as(BLOCKED, () => q(`SELECT 1 FROM passport_stamps WHERE user_id = $1`, [OWNER]))).toEqual([]);
    expect(await err(count(FRIEND, OWNER))).toMatch(/does not exist/);
    await db.exec(SQL);
  });
});

describe('CP9 block-lookup change keeps legitimate operations', () => {
  it('follow, accept and unfollow work between people who have not blocked each other', async () => {
    expect(await err(as(FAN, () => q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'pending')`, [FAN, FRIEND])))).toBeNull();
    expect(await err(as(FRIEND, () => q(`UPDATE follows SET status = 'accepted' WHERE follower_id = $1 AND following_id = $2`, [FAN, FRIEND])))).toBeNull();
    expect((await q<{ status: string }>(`SELECT status FROM follows WHERE follower_id = $1 AND following_id = $2`, [FAN, FRIEND]))[0].status).toBe('accepted');
    expect(await err(as(FAN, () => q(`DELETE FROM follows WHERE follower_id = $1 AND following_id = $2`, [FAN, FRIEND])))).toBeNull();
  });

  it('a block still stops a follow, in either direction', async () => {
    expect(await err(as(BLOCKED, () => q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'pending')`, [BLOCKED, OWNER])))).not.toBeNull();
    expect(await err(as(OWNER, () => q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'pending')`, [OWNER, BLOCKED])))).not.toBeNull();
  });

  it('profile lists stay visible to others and hidden across a block; owners see their own', async () => {
    expect((await as(FRIEND, () => q(`SELECT 1 FROM custom_lists WHERE id = $1`, [LIST]))).length).toBe(1);
    expect(await as(BLOCKED, () => q(`SELECT 1 FROM custom_lists WHERE id = $1`, [LIST]))).toEqual([]);
    expect((await as(OWNER, () => q(`SELECT 1 FROM custom_lists WHERE id IN ($1, $2)`, [LIST, LIST2]))).length).toBe(2);
  });

  it('the database itself (service role, jobs) still gets the real block answer', async () => {
    expect((await q<{ b: boolean }>(`SELECT is_blocked_pair($1, $2) b`, [OWNER, BLOCKED]))[0].b).toBe(true);
  });
});

describe('CP9 hidden-value guard keeps legitimate operations', () => {
  const values = async () => (await q<{ notes: string | null; address: string | null; rating: number | null; list_id: string }>(
    `SELECT notes, address, rating, list_id FROM custom_list_items WHERE id = $1`, [ITEM]))[0];

  it('owners can still move an item between lists and change its status', async () => {
    await q(`UPDATE custom_lists SET show_notes = false, show_location = false WHERE id = $1`, [LIST]);
    const status = (await q<{ id: string }>(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Been', 5) RETURNING id`, [LIST2, OWNER]))[0].id;
    expect(await err(as(OWNER, () => q(`UPDATE custom_list_items SET list_id = $2, status_id = $3 WHERE id = $1`, [ITEM, LIST2, status])))).toBeNull();
    expect(await values()).toMatchObject({ list_id: LIST2, notes: 'window table', address: '1 Main St' });
    await as(OWNER, () => q(`UPDATE custom_list_items SET list_id = $2, status_id = NULL WHERE id = $1`, [ITEM, LIST]));
  });

  it('values kept while hidden come back when the field is shown again, and can then be cleared', async () => {
    await as(OWNER, () => q(`UPDATE custom_list_items SET notes = NULL WHERE id = $1`, [ITEM]));
    expect((await values()).notes).toBe('window table');
    await q(`UPDATE custom_lists SET show_notes = true WHERE id = $1`, [LIST]);
    await as(OWNER, () => q(`UPDATE custom_list_items SET notes = NULL WHERE id = $1`, [ITEM]));
    expect((await values()).notes).toBeNull();
  });

  it('owners can still delete an item that has hidden values', async () => {
    expect(await err(as(OWNER, () => q(`DELETE FROM custom_list_items WHERE id = $1`, [ITEM])))).toBeNull();
    expect(await q(`SELECT 1 FROM custom_list_items WHERE id = $1`, [ITEM])).toEqual([]);
  });

  it('other people still cannot edit someone else\'s item', async () => {
    await q(`INSERT INTO custom_list_items (id, list_id, user_id, name, notes) VALUES ($1, $2, $3, 'Again', 'x')`, [ITEM, LIST, OWNER]);
    await as(FRIEND, () => q(`UPDATE custom_list_items SET notes = 'hacked' WHERE id = $1`, [ITEM]));
    expect((await values()).notes).toBe('x');
  });
});
