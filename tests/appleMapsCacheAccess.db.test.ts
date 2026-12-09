// @vitest-environment node
//
// CP10 Apple Maps gate B/C: db/proposals/apple_maps_cache_access.sql on every repository migration.
// Signed-out and signed-in callers lose direct reads of place_cache; apple_place_ids_visible only
// reports places the caller can already see; shared previews and explore keep working; no cache row
// is deleted; the rollback restores the previous access.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const SQL = readFileSync(new URL('../db/proposals/apple_maps_cache_access.sql', import.meta.url), 'utf8');
const ROLLBACK = readFileSync(new URL('../db/proposals/apple_maps_cache_access_rollback.sql', import.meta.url), 'utf8');
const id = (n: number) => `76000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = id(1), STRANGER = id(2), PRIVATE = id(3);
const L_PUBLIC = id(20), L_PRIVATE = id(21), R_OWNER = id(40), R_PRIVATE = id(41);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const visible = (uid: string | null, ids: string[]) =>
  as(uid, () => q<{ apple_place_id: string }>(`SELECT apple_place_id FROM apple_place_ids_visible($1::text[]) ORDER BY 1`, [ids]))
    .then((rows) => rows.map((r) => r.apple_place_id));

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [OWNER, STRANGER, PRIVATE]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `m${u.slice(-2)}`]);
  }
  await q(`UPDATE profiles SET is_private = (user_id = $1)`, [PRIVATE]);
  await q(`INSERT INTO restaurants (id, user_id, name, status, apple_place_id, rating) VALUES ($1, $2, 'Mikla', 'went_to', 'I0000000000000A1', 9), ($3, $4, 'Secret', 'went_to', 'I0000000000000B2', null)`, [R_OWNER, OWNER, R_PRIVATE, PRIVATE]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $3, 'Public', '🍽️', 'profile'), ($2, $3, 'Mine only', '📚', 'private')`, [L_PUBLIC, L_PRIVATE, OWNER]);
  await q(`INSERT INTO custom_list_items (list_id, user_id, name, apple_place_id) VALUES ($1, $3, 'Public spot', 'I0000000000000C3'), ($2, $3, 'Hidden spot', 'I0000000000000D4')`, [L_PUBLIC, L_PRIVATE, OWNER]);
  await q(`INSERT INTO place_cache (apple_place_id, name, address, latitude, longitude, expires_at) VALUES
    ('I0000000000000A1', 'Mikla', 'Meşrutiyet Cd. 15', 41.03, 28.97, now() + interval '7 days'),
    ('I0000000000000C3', 'Public spot', '1 Apple St', 40.0, 29.0, now() + interval '7 days')`);
  // Production still has drizzle 0002's deprecated, never-expiring apple_place_cache (the repository's
  // supabase/migrations drop it); recreate it as 0002 left it.
  await db.exec(`CREATE TABLE IF NOT EXISTS apple_place_cache (apple_place_id text PRIMARY KEY, name text, formatted_address text, fetched_at timestamptz NOT NULL DEFAULT now());
    GRANT SELECT ON apple_place_cache TO authenticated; ALTER TABLE apple_place_cache ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Authenticated users can read apple place cache" ON apple_place_cache FOR SELECT TO authenticated USING (true);
    INSERT INTO apple_place_cache (apple_place_id, name, formatted_address) VALUES ('I0000000000000A1', 'Mikla', 'old copy');`);
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('before the proposal', () => {
  it('signed-out and signed-in callers can read Apple-derived cache rows directly, in bulk', async () => {
    expect((await as(null, () => q(`SELECT * FROM place_cache`))).length).toBe(2);
    expect((await as(STRANGER, () => q(`SELECT * FROM place_cache`))).length).toBe(2);
    expect((await as(STRANGER, () => q(`SELECT * FROM apple_place_cache`))).length).toBe(1);
  });
});

describe('after apple_maps_cache_access.sql', () => {
  beforeAll(async () => { await db.exec(SQL); await db.exec(SQL); /* safe twice */ });

  it('nobody but the service role can read place_cache directly', async () => {
    expect(await err(as(null, () => q(`SELECT * FROM place_cache`)))).toMatch(/permission denied/);
    expect(await err(as(STRANGER, () => q(`SELECT * FROM place_cache`)))).toMatch(/permission denied/);
    expect(await err(as(OWNER, () => q(`SELECT * FROM place_cache`)))).toMatch(/permission denied/);
    expect(await err(as(STRANGER, () => q(`SELECT * FROM apple_place_cache`)))).toMatch(/permission denied/);
  });

  it('no cache row was deleted', async () => {
    expect((await q<{ n: number }>(`SELECT count(*)::int n FROM place_cache`))[0].n).toBe(2);
    expect((await q<{ n: number }>(`SELECT count(*)::int n FROM apple_place_cache`))[0].n).toBe(1);
  });

  it('apple_place_ids_visible reports only places the caller can already see', async () => {
    const all = ['I0000000000000A1', 'I0000000000000B2', 'I0000000000000C3', 'I0000000000000D4', 'I00000000000000Z'];
    // B2 is PRIVATE's "went to" visit: on everyone's Explore map, so resolvable (see the next test).
    expect(await visible(OWNER, all)).toEqual(['I0000000000000A1', 'I0000000000000B2', 'I0000000000000C3', 'I0000000000000D4']);
    const stranger = await visible(STRANGER, all);
    expect(stranger).toContain('I0000000000000C3');          // public list item
    expect(stranger).not.toContain('I0000000000000D4');       // private list item
    expect(stranger).not.toContain('I00000000000000Z');       // saved by nobody
    expect(await visible(PRIVATE, all)).toContain('I0000000000000B2');
  });

  it('places on the caller\'s Explore map count as visible; blocks still apply', async () => {
    // PRIVATE's "went to" visit appears anonymously on everyone's Explore map, so its pin may be resolved.
    expect(await visible(STRANGER, ['I0000000000000B2'])).toEqual(['I0000000000000B2']);
    await q(`INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)`, [PRIVATE, STRANGER]);
    expect(await visible(STRANGER, ['I0000000000000B2'])).toEqual([]);
    await q(`DELETE FROM blocked_users WHERE blocker_id = $1`, [PRIVATE]);
    // A private account's "want to go" save is not on anyone else's map.
    await q(`UPDATE restaurants SET status = 'to_go' WHERE id = $1`, [R_PRIVATE]);
    expect(await visible(STRANGER, ['I0000000000000B2'])).toEqual([]);
    await q(`UPDATE restaurants SET status = 'went_to' WHERE id = $1`, [R_PRIVATE]);
  });

  it('signed-out callers cannot use it', async () => {
    expect(await err(visible(null, ['I0000000000000A1']))).toMatch(/permission denied/);
  });

  it('a request for more than 200 ids returns nothing', async () => {
    const many = Array.from({ length: 201 }, (_, i) => (i === 0 ? 'I0000000000000A1' : `I${String(i).padStart(15, '0')}`));
    expect(await visible(OWNER, many)).toEqual([]);
  });

  it('signed-out shared previews still work (definer function, unaffected by the revoke)', async () => {
    const restaurant = (await as(null, () => q<{ p: Record<string, unknown> | null }>(`SELECT get_shared_preview('restaurant', $1) p`, [R_OWNER])))[0].p;
    expect(restaurant).toMatchObject({ name: 'Mikla', apple_place_id: 'I0000000000000A1' });
    const list = (await as(null, () => q<{ p: { items?: { name: string }[] } | null }>(`SELECT get_shared_preview('custom_list', $1) p`, [L_PUBLIC])))[0].p;
    expect(list?.items?.map((i) => i.name)).toEqual(['Public spot']);
    const hidden = (await as(null, () => q<{ p: unknown }>(`SELECT get_shared_preview('custom_list', $1) p`, [L_PRIVATE])))[0].p;
    expect(hidden).toBeNull();
  });

  it('signed-in explore still gets place details through its definer function', async () => {
    const rows = await as(STRANGER, () => q<{ name: string; address: string | null }>(`SELECT * FROM get_explore_places('all')`));
    expect(rows.find((r) => r.name === 'Mikla')?.address).toBe('Meşrutiyet Cd. 15');
  });

  it('with no cache rows at all (release setting), Explore, ratings and previews still work from saved data', async () => {
    const saved = (await q<{ n: number }>(`SELECT count(*)::int n FROM place_cache`))[0].n;
    await q(`UPDATE place_cache SET expires_at = now() - interval '1 second'`); // as if every row had lapsed
    const rows = await as(STRANGER, () => q<{ name: string; latitude: number | null; avg_rating: number | null; apple_place_id: string | null }>(`SELECT * FROM get_discovery_places('all')`));
    const mikla = rows.find((r) => r.apple_place_id === 'I0000000000000A1');
    expect(mikla?.name).toBe('Mikla');          // the saved name
    expect(mikla?.latitude).toBeNull();         // no pin until the app resolves it on demand
    expect(mikla?.avg_rating).toBe(9);          // Afiyeat ratings don't depend on the cache
    expect(await visible(STRANGER, ['I0000000000000A1'])).toEqual(['I0000000000000A1']); // ...which it may
    const old = await as(STRANGER, () => q<{ name: string }>(`SELECT * FROM get_explore_places('all')`));
    expect(old.find((r) => r.name === 'Mikla')).toBeTruthy();
    const preview = (await as(null, () => q<{ p: Record<string, unknown> | null }>(`SELECT get_shared_preview('restaurant', $1) p`, [R_OWNER])))[0].p;
    expect(preview).toMatchObject({ name: 'Mikla' });
    await q(`UPDATE place_cache SET expires_at = now() + interval '7 days'`);
    expect((await q<{ n: number }>(`SELECT count(*)::int n FROM place_cache`))[0].n).toBe(saved);
  });

  it('the rollback restores direct reads and removes the function', async () => {
    await db.exec(ROLLBACK);
    expect((await as(null, () => q(`SELECT * FROM place_cache`))).length).toBe(2);
    expect((await as(STRANGER, () => q(`SELECT * FROM apple_place_cache`))).length).toBe(1);
    expect(await err(visible(OWNER, ['I0000000000000A1']))).toMatch(/does not exist/);
    await db.exec(SQL);
  });
});
