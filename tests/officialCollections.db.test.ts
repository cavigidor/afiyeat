// @vitest-environment node
//
// CP11 Afiyeat Picks: db/proposals/official_collections.sql on every repository migration plus the
// CP15 Apple Maps access proposal. Ordinary and admin accounts, signed out, drafts vs published,
// what items expose, Apple place visibility, community discovery and the rollback.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const SQL = read('official_collections.sql');
const id = (n: number) => `7a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = id(1), USER = id(2), OTHER_ADMIN = id(3);
const PICKS = id(20), USER_LIST = id(21), OTHER_ADMIN_LIST = id(22);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const save = (uid: string, list: string, title = 'Chicago - Coffee Shops to Explore') =>
  as(uid, () => q(`SELECT save_official_collection($1, $2, 'Curated by Afiyeat.', 'coffee_shops', 'Chicago', 'sunrise', 1)`, [list, title]));
const status = (uid: string, list: string, s: string) => as(uid, () => q(`SELECT set_official_collection_status($1, $2)`, [list, s]));
const listAs = (uid: string | null, preset: string | null = null) =>
  as(uid, () => q<{ list_id: string; status: string; item_count: number }>(`SELECT * FROM get_official_collections($1)`, [preset]));
const detailAs = (uid: string | null, list = PICKS) =>
  as(uid, () => q<{ c: Record<string, unknown> | null }>(`SELECT get_official_collection($1) c`, [list])).then((r) => r[0].c);

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [ADMIN, USER, OTHER_ADMIN]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `o${u.slice(-2)}`]);
  }
  await q(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin'), ($2, 'admin')`, [ADMIN, OTHER_ADMIN]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES
    ($1, $4, 'Coffee picks', '☕', 'profile'), ($2, $5, 'My coffee', '☕', 'profile'), ($3, $6, 'Theirs', '☕', 'private')`,
    [PICKS, USER_LIST, OTHER_ADMIN_LIST, ADMIN, USER, OTHER_ADMIN]);
  await db.exec(read('apple_maps_cache_access.sql'));
  await db.exec(SQL);
  await db.exec(SQL); // safe twice
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('who can make something official', () => {
  it('ordinary users can neither designate their own list nor touch the table', async () => {
    expect(await err(save(USER, USER_LIST))).toMatch(/not_authorized/);
    expect(await err(as(USER, () => q(`INSERT INTO official_collections (list_id, title, description, preset_key) VALUES ($1, 'x', 'y', 'books')`, [USER_LIST])))).toMatch(/permission denied/);
    expect(await err(as(USER, () => q(`SELECT * FROM official_collections`)))).toMatch(/permission denied/);
    expect(await err(as(USER, () => q(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')`, [USER])))).not.toBeNull();
  });

  it('an admin can designate only a list they own', async () => {
    expect(await err(save(ADMIN, USER_LIST))).toMatch(/not_your_list/);
    expect(await err(save(ADMIN, OTHER_ADMIN_LIST))).toMatch(/not_your_list/);
    expect(await err(save(ADMIN, PICKS))).toBeNull();
  });

  it('designating makes the underlying list private (never also a community list)', async () => {
    expect((await q<{ visibility: string }>(`SELECT visibility FROM custom_lists WHERE id = $1`, [PICKS]))[0].visibility).toBe('private');
    const community = await as(USER, () => q<{ list_name: string }>(`SELECT list_name FROM get_explore_lists('all', NULL, 50, 0)`));
    expect(community.map((l) => l.list_name)).not.toContain('Coffee picks');
  });

  it('only admins can publish, and not an empty collection', async () => {
    expect(await err(status(USER, PICKS, 'published'))).toMatch(/not_authorized/);
    expect(await err(status(ADMIN, PICKS, 'published'))).toMatch(/empty_collection/);
    expect(await err(status(OTHER_ADMIN, PICKS, 'published'))).toMatch(/not_found/); // another admin's collection
  });
});

describe('drafts stay private', () => {
  beforeAll(async () => {
    await q(`INSERT INTO custom_list_items (list_id, user_id, name, notes, apple_place_id, address, latitude, longitude, rating, status, completed_at, price_level)
      VALUES ($1, $2, 'Bean There', 'Bright, quiet, great pour-over.', 'I00000000000COF1', '1 Apple St', 41.9, -87.6, 9, 'done', now(), 2),
             ($1, $2, 'Corner Roast', NULL, NULL, '22 W Typed Ave', 41.8, -87.7, 3, 'todo', NULL, NULL)`, [PICKS, ADMIN]);
  });

  it('a draft is invisible to ordinary users through both readers; admins see it', async () => {
    expect(await listAs(USER)).toEqual([]);
    expect(await detailAs(USER)).toBeNull();
    expect((await listAs(ADMIN)).map((c) => c.status)).toEqual(['draft']);
    expect(await detailAs(ADMIN)).toMatchObject({ status: 'draft' });
  });

  it('signed-out callers can use neither reader', async () => {
    expect(await err(listAs(null))).toMatch(/permission denied/);
    expect(await err(detailAs(null))).toMatch(/permission denied/);
  });

  it('Apple details for a draft collection\'s places are not resolvable by others', async () => {
    const ids = await as(USER, () => q<{ apple_place_id: string }>(`SELECT * FROM apple_place_ids_visible(ARRAY['I00000000000COF1'])`));
    expect(ids).toEqual([]);
  });
});

describe('published', () => {
  beforeAll(async () => { await status(ADMIN, PICKS, 'published'); });

  it('everyone signed in sees it, filtered by preset', async () => {
    expect((await listAs(USER)).map((c) => c.list_id)).toEqual([PICKS]);
    expect((await listAs(USER, 'coffee_shops'))[0]).toMatchObject({ list_id: PICKS, item_count: 2, status: 'published' });
    expect(await listAs(USER, 'books')).toEqual([]);
  });

  it('items carry the name, editorial note and Apple ID only: no rating, status, completion, price, owner', async () => {
    const c = (await detailAs(USER)) as { items: Record<string, unknown>[]; description: string };
    expect(c.description).toBe('Curated by Afiyeat.');
    expect(c).not.toHaveProperty('user_id');
    // Both fixture items are inserted in one transaction (same created_at), so look them up by name.
    const byName = (n: string) => c.items.find((i) => i.name === n);
    expect(byName('Bean There')).toEqual({ id: expect.any(String), name: 'Bean There', note: 'Bright, quiet, great pour-over.', apple_place_id: 'I00000000000COF1', address: null, latitude: null, longitude: null });
    // A typed location (no Apple ID) is the editor's own and is kept.
    expect(byName('Corner Roast')).toMatchObject({ name: 'Corner Roast', note: null, address: '22 W Typed Ave', latitude: 41.8 });
    for (const item of c.items) for (const k of ['rating', 'status', 'completed_at', 'price_level', 'user_id']) expect(item).not.toHaveProperty(k);
  });

  it('the underlying private list and items still can\'t be read directly by others', async () => {
    expect(await as(USER, () => q(`SELECT 1 FROM custom_lists WHERE id = $1`, [PICKS]))).toEqual([]);
    expect(await as(USER, () => q(`SELECT 1 FROM custom_list_items WHERE list_id = $1`, [PICKS]))).toEqual([]);
  });

  it('their Apple places become resolvable (details on demand), nothing else', async () => {
    const ids = await as(USER, () => q<{ apple_place_id: string }>(`SELECT * FROM apple_place_ids_visible(ARRAY['I00000000000COF1', 'I0000000000NOPE1'])`));
    expect(ids.map((r) => r.apple_place_id)).toEqual(['I00000000000COF1']);
  });

  it('unpublishing hides it again; removing the designation keeps the list', async () => {
    await status(ADMIN, PICKS, 'draft');
    expect(await listAs(USER)).toEqual([]);
    expect(await err(as(USER, () => q(`SELECT remove_official_collection($1)`, [PICKS])))).toMatch(/not_authorized/);
    await as(ADMIN, () => q(`SELECT remove_official_collection($1)`, [PICKS]));
    expect(await listAs(ADMIN)).toEqual([]);
    expect((await q(`SELECT 1 FROM custom_lists WHERE id = $1`, [PICKS])).length).toBe(1);
  });

  it('rolls back cleanly', async () => {
    await db.exec(read('official_collections_rollback.sql'));
    expect(await err(listAs(USER))).toMatch(/does not exist/);
    expect((await q(`SELECT count(*)::int n FROM custom_list_items WHERE list_id = $1`, [PICKS]))[0]).toEqual({ n: 2 });
    await db.exec(SQL);
  });
});
