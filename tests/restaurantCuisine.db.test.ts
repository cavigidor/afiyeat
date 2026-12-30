// @vitest-environment node
//
// My Restaurants Cuisine (db/proposals/my_restaurants_cuisine.sql) on an in-process database with every
// repository migration (Lists V2 owner fields included), then the proposal twice. Isolated.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const SQL = readFileSync(new URL('../db/proposals/my_restaurants_cuisine.sql', import.meta.url), 'utf8');
const ROLLBACK = readFileSync(new URL('../db/proposals/my_restaurants_cuisine_rollback.sql', import.meta.url), 'utf8');
const id = (n: number) => `73000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = id(1), FOLLOWER = id(2), STRANGER = id(3), R1 = id(11), R2 = id(12), OTHERS = id(13);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const refused = async (p: Promise<unknown>, re = /permission denied|row-level security|violates/) => {
  let err: unknown = null;
  try { await p; } catch (e) { err = e; }
  expect(err, 'expected refusal').toBeTruthy();
  expect(String((err as Error).message)).toMatch(re);
};
const put = (who: string | null, rid: string, values: unknown, owner = who) =>
  as(who, () => q(`INSERT INTO restaurant_owner_values (restaurant_id, user_id, "values") VALUES ($1, $2, $3)
    ON CONFLICT (restaurant_id) DO UPDATE SET user_id = excluded.user_id, "values" = excluded."values"`, [rid, owner, JSON.stringify(values)]));

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [OWNER, FOLLOWER, STRANGER]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `c${u.slice(-2)}`]);
  }
  await q(`UPDATE profiles SET is_private = false`);
  await q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'accepted')`, [FOLLOWER, OWNER]);
  await q(`INSERT INTO restaurants (id, user_id, name, status) VALUES ($1, $3, 'Som Tam', 'went_to'), ($2, $3, 'Luigi''s', 'to_go'), ($4, $5, 'Other', 'went_to')`, [R1, R2, OWNER, OTHERS, STRANGER]);
  await db.exec(SQL);
  await db.exec(SQL); // safe to run twice
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('My Restaurants Cuisine', () => {
  it('the owner can save, change, read and clear a cuisine', async () => {
    await put(OWNER, R1, { c_cuisine: 'Thai' });
    await put(OWNER, R1, { c_cuisine: 'Lao' });
    expect(await as(OWNER, () => q(`SELECT "values" FROM restaurant_owner_values WHERE restaurant_id = $1`, [R1]))).toEqual([{ values: { c_cuisine: 'Lao' } }]);
    await as(OWNER, () => q(`DELETE FROM restaurant_owner_values WHERE restaurant_id = $1`, [R1]));
    expect(await as(OWNER, () => q(`SELECT 1 FROM restaurant_owner_values`))).toEqual([]);
    await put(OWNER, R1, { c_cuisine: 'Thai' });
  });

  it('only the owner: followers, strangers and signed-out visitors see and change nothing', async () => {
    for (const who of [FOLLOWER, STRANGER]) {
      expect(await as(who, () => q(`SELECT * FROM restaurant_owner_values`))).toEqual([]);
      expect(await as(who, () => q(`UPDATE restaurant_owner_values SET "values" = '{}' RETURNING 1`))).toEqual([]);
      expect(await as(who, () => q(`DELETE FROM restaurant_owner_values RETURNING 1`))).toEqual([]);
    }
    await refused(as(null, () => q(`SELECT * FROM restaurant_owner_values`)));
    await refused(put(null, R1, { c_cuisine: 'X' }, OWNER));
  });

  it("nobody can attach details to someone else's restaurant, or claim to be its owner", async () => {
    await refused(put(STRANGER, R2, { c_cuisine: 'Italian' })); // R2 belongs to OWNER
    await refused(put(STRANGER, R2, { c_cuisine: 'Italian' }, OWNER)); // pretending to be OWNER
    await refused(put(OWNER, OTHERS, { c_cuisine: 'Italian' })); // OWNER on STRANGER's restaurant
  });

  it('accepts only Cuisine, as short text', async () => {
    await refused(put(OWNER, R2, { c_cuisine: '' }), /check constraint|violates/);
    await refused(put(OWNER, R2, { c_cuisine: '   ' }), /check constraint|violates/);
    await refused(put(OWNER, R2, { c_cuisine: 'x'.repeat(61) }), /check constraint|violates/);
    await refused(put(OWNER, R2, { c_cuisine: 7 }), /check constraint|violates/);
    await refused(put(OWNER, R2, { c_notes: 'secret' }), /check constraint|violates/);
    await refused(put(OWNER, R2, ['Thai']), /check constraint|violates/);
    await put(OWNER, R2, {});
    await put(OWNER, R2, { c_cuisine: 'Italian' });
  });

  it('leaves the restaurants table, its grants and its visibility exactly as they were', async () => {
    const cols = await q<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'restaurants' ORDER BY 1`);
    expect(cols.map((c) => c.column_name)).not.toContain('cuisine');
    const policies = await q<{ n: number }>(`SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'restaurants'`);
    await db.exec(ROLLBACK);
    expect(await q<{ n: number }>(`SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'restaurants'`)).toEqual(policies);
    await db.exec(SQL);
    await put(OWNER, R2, { c_cuisine: 'Italian' });
  });

  it('deleting the restaurant or the account deletes its details', async () => {
    await q(`DELETE FROM restaurants WHERE id = $1`, [R2]);
    expect(await q(`SELECT 1 FROM restaurant_owner_values WHERE restaurant_id = $1`, [R2])).toEqual([]);
    await q(`DELETE FROM auth.users WHERE id = $1`, [OWNER]);
    expect(await q(`SELECT 1 FROM restaurant_owner_values`)).toEqual([]);
  });

  it('rolls back cleanly and applies again', async () => {
    await db.exec(ROLLBACK);
    expect(await q(`SELECT to_regclass('public.restaurant_owner_values') AS t`)).toEqual([{ t: null }]);
    await db.exec(SQL);
  });
});
