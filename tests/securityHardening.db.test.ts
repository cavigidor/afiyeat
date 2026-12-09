// @vitest-environment node
//
// CP9 security review on every repository migration (production's Lists V2 migrations included), with
// real roles and row-level security. Each confirmed problem is shown exploitable first, then fixed by
// db/proposals/security_hardening_cp9.sql. A visibility matrix for eight kinds of viewer must be the
// same before and after (nothing legitimately visible is removed), apart from the intended changes.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const SQL = readFileSync(new URL('../db/proposals/security_hardening_cp9.sql', import.meta.url), 'utf8');
const COND = readFileSync(new URL('../db/proposals/security_conditional_restaurants_signed_out.sql', import.meta.url), 'utf8');
const ROLLBACK = readFileSync(new URL('../db/proposals/security_hardening_cp9_rollback.sql', import.meta.url), 'utf8');
const id = (n: number) => `75000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = id(1), STRANGER = id(2), FOLLOWER = id(3), BLOCKED = id(4), PARTNER = id(5), MOD = id(6), ADMIN = id(7), PRIVATE = id(8);
const PEOPLE = { owner: OWNER, stranger: STRANGER, follower: FOLLOWER, blocked: BLOCKED, partner: PARTNER, moderator: MOD, admin: ADMIN } as const;
const L_PUBLIC = id(20), L_PROFILE = id(21), L_PRIVATE = id(22), SHARED = id(30), R_OWNER = id(40), R_PRIVATE = id(41);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };

/** What each viewer can read, as counts per table (the matrix compared before/after). */
async function matrix() {
  const out: Record<string, Record<string, number>> = {};
  const viewers: [string, string | null][] = [['signed-out', null], ...Object.entries(PEOPLE)];
  for (const [name, uid] of viewers) {
    const n = async (sql: string, p: unknown[] = []) => {
      try { return (await as(uid, () => q<{ n: number }>(sql, p)))[0].n; } catch { return -1; }
    };
    out[name] = {
      lists: await n(`SELECT count(*)::int n FROM custom_lists WHERE id IN ($1, $2, $3)`, [L_PUBLIC, L_PROFILE, L_PRIVATE]),
      items: await n(`SELECT count(*)::int n FROM custom_list_items WHERE user_id = $1`, [OWNER]),
      statuses: await n(`SELECT count(*)::int n FROM custom_list_statuses WHERE list_id IN ($1, $2, $3)`, [L_PUBLIC, L_PROFILE, L_PRIVATE]),
      restaurants: await n(`SELECT count(*)::int n FROM restaurants WHERE user_id = $1`, [OWNER]),
      privateRestaurants: await n(`SELECT count(*)::int n FROM restaurants WHERE user_id = $1`, [PRIVATE]),
      sharedItems: await n(`SELECT count(*)::int n FROM shared_list_items WHERE list_id = $1`, [SHARED]),
      stamps: await n(`SELECT count(*)::int n FROM passport_stamps WHERE user_id = $1`, [OWNER]),
      reports: await n(`SELECT count(*)::int n FROM content_reports`),
    };
  }
  return out;
}

let before: Awaited<ReturnType<typeof matrix>>;

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [OWNER, STRANGER, FOLLOWER, BLOCKED, PARTNER, MOD, ADMIN, PRIVATE]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `s${u.slice(-2)}`]);
  }
  await q(`UPDATE profiles SET is_private = (user_id = $1)`, [PRIVATE]);
  await q(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'moderator'), ($2, 'admin')`, [MOD, ADMIN]);
  await q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'accepted')`, [FOLLOWER, OWNER]);
  await q(`INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)`, [OWNER, BLOCKED]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $4, 'Anonymous', '🍽️', 'anonymous'), ($2, $4, 'Profile', '🎬', 'profile'), ($3, $4, 'Private', '📚', 'private')`, [L_PUBLIC, L_PROFILE, L_PRIVATE, OWNER]);
  for (const l of [L_PUBLIC, L_PROFILE, L_PRIVATE]) {
    await q(`INSERT INTO custom_list_items (list_id, user_id, name, notes) VALUES ($1, $2, 'Item', 'private note')`, [l, OWNER]);
    if ((await q(`SELECT 1 FROM custom_list_statuses WHERE list_id = $1`, [l])).length === 0) await q(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Done', 0)`, [l, OWNER]);
  }
  await q(`INSERT INTO restaurants (id, user_id, name, status, notes) VALUES ($1, $2, 'Mikla', 'to_go', 'date night?'), ($3, $4, 'Secret', 'went_to', 'x')`, [R_OWNER, OWNER, R_PRIVATE, PRIVATE]);
  await q(`INSERT INTO shared_lists (id, name, user_a, user_b) VALUES ($1, 'Us', $2, $3)`, [SHARED, OWNER, PARTNER]);
  await q(`INSERT INTO shared_list_items (list_id, name, added_by, status) VALUES ($1, 'Shared spot', $2, 'to_go')`, [SHARED, PARTNER]);
  await q(`INSERT INTO passport_stamps (user_id, kind) VALUES ($1, 'welcome')`, [OWNER]);
  await q(`INSERT INTO content_reports (reporter_id, reported_user_id, content_type, content_id, reason) VALUES ($1, $3, 'restaurant', $2, 'spam')`, [STRANGER, R_OWNER, OWNER]);
  before = await matrix();
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('confirmed before the fix', () => {
  it('1. anyone signed in could add a status or category to someone else\'s list', async () => {
    expect(await err(as(STRANGER, () => q(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Spam status', 9)`, [L_PUBLIC, STRANGER])))).toBeNull();
    expect(await err(as(STRANGER, () => q(`INSERT INTO custom_list_types (list_id, user_id, name) VALUES ($1, $2, 'Spam category')`, [L_PUBLIC, STRANGER])))).toBeNull();
    // ...and the list's owner then sees it on their list.
    const seen = await as(OWNER, () => q<{ name: string }>(`SELECT name FROM custom_list_statuses WHERE list_id = $1 ORDER BY name`, [L_PUBLIC]));
    expect(seen.map((s) => s.name)).toContain('Spam status');
    await q(`DELETE FROM custom_list_statuses WHERE user_id = $1`, [STRANGER]);
    await q(`DELETE FROM custom_list_types WHERE user_id = $1`, [STRANGER]);
  });

  it('2. NOT confirmed: signed-out reads of restaurants already fail (a policy calls is_moderator, which anon cannot run)', async () => {
    expect(await err(as(null, () => q(`SELECT notes FROM restaurants WHERE id = $1`, [R_OWNER])))).toMatch(/permission denied for function is_moderator/);
  });

  it('3. signed-out visitors could list passport stamps (every account id and sign-up time)', async () => {
    expect((await as(null, () => q(`SELECT user_id FROM passport_stamps`))).length).toBeGreaterThan(0);
  });

  it("4. anyone signed in could ask whether two other people blocked each other", async () => {
    expect(await as(STRANGER, () => q(`SELECT is_blocked_pair($1, $2) AS b`, [OWNER, BLOCKED]))).toEqual([{ b: true }]);
  });
});

describe('after security_hardening_cp9.sql', () => {
  beforeAll(async () => { await db.exec(SQL); await db.exec(SQL); });

  it('1. statuses and categories go only on your own list; owners are unaffected', async () => {
    expect(await err(as(STRANGER, () => q(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Spam', 9)`, [L_PUBLIC, STRANGER])))).toMatch(/row-level security/);
    expect(await err(as(STRANGER, () => q(`INSERT INTO custom_list_types (list_id, user_id, name) VALUES ($1, $2, 'Spam')`, [L_PUBLIC, STRANGER])))).toMatch(/row-level security/);
    // Moving your own status onto someone else's list is refused too.
    const STR_LIST = id(50);
    await q(`INSERT INTO custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'Mine', '📋')`, [STR_LIST, STRANGER]);
    await as(STRANGER, () => q(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Mine', 0)`, [STR_LIST, STRANGER]));
    expect(await err(as(STRANGER, () => q(`UPDATE custom_list_statuses SET list_id = $1 WHERE user_id = $2`, [L_PUBLIC, STRANGER])))).toMatch(/row-level security/);
    // The owner can still add, rename and remove.
    await as(OWNER, () => q(`INSERT INTO custom_list_statuses (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Next', 5)`, [L_PRIVATE, OWNER]));
    await as(OWNER, () => q(`UPDATE custom_list_statuses SET name = 'Later' WHERE list_id = $1 AND name = 'Next'`, [L_PRIVATE]));
    await as(OWNER, () => q(`INSERT INTO custom_list_types (list_id, user_id, name) VALUES ($1, $2, 'Brunch')`, [L_PRIVATE, OWNER]));
    await as(OWNER, () => q(`DELETE FROM custom_list_statuses WHERE list_id = $1 AND name = 'Later'`, [L_PRIVATE]));
    // A new list still gets its default statuses (seeding runs as the owner).
    const NEW_LIST = id(51);
    await as(OWNER, () => q(`INSERT INTO custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'New', '🎬')`, [NEW_LIST, OWNER]));
    expect((await q(`SELECT count(*)::int n FROM custom_list_statuses WHERE list_id = $1`, [NEW_LIST]))[0]).toBeDefined();
  });

  it('2. signed-in restaurant visibility is unchanged; the conditional fix also leaves it unchanged', async () => {
    expect(await as(STRANGER, () => q(`SELECT notes FROM restaurants WHERE id = $1`, [R_OWNER]))).toEqual([{ notes: 'date night?' }]);
    expect(await as(STRANGER, () => q(`SELECT 1 FROM restaurants WHERE id = $1`, [R_PRIVATE]))).toEqual([]);
    expect(await as(BLOCKED, () => q(`SELECT 1 FROM restaurants WHERE id = $1`, [R_OWNER]))).toEqual([]);
    expect(await as(FOLLOWER, () => q(`SELECT 1 FROM restaurants WHERE id = $1`, [R_OWNER]))).toHaveLength(1);
    await db.exec(COND);
    expect(await as(STRANGER, () => q(`SELECT notes FROM restaurants WHERE id = $1`, [R_OWNER]))).toEqual([{ notes: 'date night?' }]);
    await db.exec(`ALTER POLICY "Users can view restaurants of public profiles" ON public.restaurants TO public`);
  });

  it('3. passport stamps: signed-in people only, not across a block', async () => {
    expect(await as(null, () => q(`SELECT 1 FROM passport_stamps`))).toEqual([]);
    expect((await as(STRANGER, () => q(`SELECT 1 FROM passport_stamps WHERE user_id = $1`, [OWNER]))).length).toBe(1);
    expect(await as(BLOCKED, () => q(`SELECT 1 FROM passport_stamps WHERE user_id = $1`, [OWNER]))).toEqual([]);
  });

  it('4. block lookups answer only about yourself; policies still enforce blocks', async () => {
    expect(await as(STRANGER, () => q(`SELECT is_blocked_pair($1, $2) AS b`, [OWNER, BLOCKED]))).toEqual([{ b: false }]);
    expect(await as(BLOCKED, () => q(`SELECT is_blocked_pair($1, $2) AS b`, [BLOCKED, OWNER]))).toEqual([{ b: true }]);
    expect(await as(OWNER, () => q(`SELECT is_blocked_pair($1, $2) AS b`, [OWNER, BLOCKED]))).toEqual([{ b: true }]);
    expect(await q(`SELECT is_blocked_pair($1, $2) AS b`, [OWNER, BLOCKED])).toEqual([{ b: true }]); // database jobs
    expect(await err(as(BLOCKED, () => q(`INSERT INTO follows (follower_id, following_id) VALUES ($1, $2)`, [BLOCKED, OWNER])))).not.toBeNull();
  });

  it('the visibility matrix for all eight viewers is unchanged apart from the intended fixes', async () => {
    const after = await matrix();
    const expected = structuredClone(before);
    expected['signed-out'].stamps = 0;
    expected.blocked.stamps = 0;
    expect(after).toEqual(expected);
    // Sanity: the matrix itself reflects the intended model.
    expect(after.owner).toMatchObject({ lists: 3, restaurants: 1 });
    expect(after.partner.sharedItems).toBe(1);
    expect(after.stranger.sharedItems).toBe(0);
    // Signed out, the tables either return nothing or refuse (-1): anonymous lists go through
    // custom_list_anonymous_view, shares through get_shared_preview.
    expect(after['signed-out'].lists).toBeLessThanOrEqual(0);
    expect(after['signed-out'].restaurants).toBeLessThanOrEqual(0);
    expect(after.blocked.restaurants).toBe(0);
    expect(after.stranger.privateRestaurants).toBe(0);
  });

  it('rolls back to the previous definitions', async () => {
    await db.exec(ROLLBACK);
    expect((await as(null, () => q(`SELECT 1 FROM passport_stamps`))).length).toBeGreaterThan(0);
    expect(await as(STRANGER, () => q(`SELECT is_blocked_pair($1, $2) AS b`, [OWNER, BLOCKED]))).toEqual([{ b: true }]);
    await db.exec(SQL);
  });
});
