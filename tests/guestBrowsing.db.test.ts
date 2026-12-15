// @vitest-environment node
//
// CP17 guest browsing: db/proposals/guest_browsing.sql on an isolated in-process copy of every
// repository migration plus the proposals it builds on (apple_maps_cache_access.sql,
// official_collections.sql). Signed out (the `anon` role, as PostgREST runs a request without a
// session), ordinary and blocked signed-in people, followers, admins. Defaults, field allowlists,
// guessed and mismatched ids, revocation, blocking, direct table access, paging, rollback.
//
// By default the database is PGlite (in-process). With GUEST_PG_URL set, the very same tests run on a
// real, throwaway PostgreSQL server instead - supabase/tests/guest-browsing/run.sh starts one, replays
// every migration into it and runs this file against it.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationScripts, replayMigrations } from './fixtures/replayMigrations';

interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  close(): Promise<unknown>;
}

async function openDb(): Promise<Db> {
  const url = process.env.GUEST_PG_URL;
  if (!url) return (await replayMigrations()) as unknown as Db;
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, { max: 1, onnotice: () => undefined, types: { bigint: postgres.BigInt } });
  const real: Db = {
    query: async <T>(text: string, params: unknown[] = []) => ({ rows: (await sql.unsafe(text, params as never[])) as unknown as T[] }),
    exec: async (text: string) => sql.unsafe(text).simple(),
    close: () => sql.end(),
  };
  for (const m of migrationScripts()) {
    try { await real.exec(m.sql); } catch (e) { throw new Error(`${m.name}: ${(e as Error).message}`); }
  }
  return real;
}

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const SQL = read('guest_browsing.sql');
const ROLLBACK = read('guest_browsing_rollback.sql');
const id = (n: number) => `7b000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ALICE = id(1), BOB = id(2), CAROL = id(3), ADMIN = id(4), VIEWER = id(5), FOLLOWER = id(6), BLOCKED = id(7), OTHER_ADMIN = id(8), HIDDEN = id(9);
// Alice's lists
const WINES = id(20), BOOKS = id(21), PRIVATE_LIST = id(22), ANON_LIST = id(23), LEGACY = id(24), EMPTY = id(25);
const BOB_LIST = id(30), CAROL_LIST = id(31), HIDDEN_LIST = id(32);
const PICK_OK = id(40), PICK_UNAPPROVED = id(41), PICK_DRAFT = id(42), OTHER_PICK = id(43);
const RED = id(50);

let db: Db;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const one = async <T = unknown>(uid: string | null, sql: string, p: unknown[] = []) => as(uid, () => q<{ r: T }>(sql, p)).then((r) => r[0]?.r ?? null);

type Json = Record<string, unknown>;
const guestProfile = (uid: string | null, who: string, limit?: number) => one<Json>(uid, `SELECT guest_profile($1${limit ? ', $2' : ''}) r`, limit ? [who, limit] : [who]);
const guestList = (uid: string | null, owner: string, list: string, limit?: number, offset?: number) =>
  one<Json>(uid, `SELECT guest_list($1, $2, $3, $4) r`, [owner, list, limit ?? 20, offset ?? 0]);
const guestCollection = (uid: string | null, list: string) => one<Json>(uid, `SELECT guest_collection($1) r`, [list]);
const collections = (uid: string | null, preset: string | null = null, limit = 20, offset = 0) =>
  as(uid, () => q<Json>(`SELECT * FROM guest_collections($1, $2, $3)`, [preset, limit, offset]));
const search = (uid: string | null, query: string, limit = 20, offset = 0) =>
  as(uid, () => q<{ username: string }>(`SELECT * FROM guest_search_profiles($1, $2, $3)`, [query, limit, offset]));
const setProfile = (uid: string, on: boolean) => as(uid, () => q(`SELECT set_my_guest_profile_visibility($1)`, [on]));
const setList = (uid: string, list: string, on: boolean) => as(uid, () => q(`SELECT set_my_guest_list_visibility($1, $2)`, [list, on]));
const approve = (uid: string, list: string, on: boolean) => as(uid, () => q(`SELECT set_official_collection_guest_visibility($1, $2)`, [list, on]));
const asOwner = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => q<T>(sql, p); // the migration role (bypasses RLS)

beforeAll(async () => {
  db = await openDb();
  const users: [string, string, string | null, boolean][] = [
    [ALICE, 'alice_eats', 'Alice Doğan', false], [BOB, 'bob', 'Bob', false], [CAROL, 'carol', 'Carol Private', true],
    [ADMIN, 'afiyeat_editor', 'Editor', false], [VIEWER, 'viewer', 'Viewer', false], [FOLLOWER, 'follower', 'Follower', false],
    [BLOCKED, 'blocked_one', 'Blocked', false], [OTHER_ADMIN, 'other_admin', 'Other admin', false], [HIDDEN, 'hidden_user', 'Hidden', false],
  ];
  for (const [u, username, name, priv] of users) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${username}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id) VALUES ($1)`, [u]);
    await q(`UPDATE profiles SET username = $2, display_name = $3, is_private = $4, avatar_emoji = '🦊', avatar_color = '#194B38', avatar_url = 'https://example.test/private-photo.jpg', bio = 'my secret bio' WHERE user_id = $1`, [u, username, name, priv]);
  }
  await q(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin'), ($2, 'admin')`, [ADMIN, OTHER_ADMIN]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, color, visibility) VALUES
    ($1, $8, 'Wines I love', '🍷', '#7B4FA0', 'profile'),
    ($2, $8, 'Books', '📚', '#2A5C9A', 'profile'),
    ($3, $8, 'Secret wines', '🍷', '#7B4FA0', 'private'),
    ($4, $8, 'Anonymous drinks', '🍸', '#7B4FA0', 'anonymous'),
    ($5, $8, 'Old list', '📋', '#999999', 'profile'),
    ($6, $8, 'Empty movies', '🎬', '#333333', 'profile'),
    ($7, $9, 'Bob coffee', '☕', '#8D6E63', 'profile')`, [WINES, BOOKS, PRIVATE_LIST, ANON_LIST, LEGACY, EMPTY, BOB_LIST, ALICE, BOB]);
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $3, 'Carol books', '📚', 'profile'), ($2, $4, 'Hidden user wines', '🍷', 'profile')`, [CAROL_LIST, HIDDEN_LIST, CAROL, HIDDEN]);
  await q(`INSERT INTO custom_list_types (id, list_id, user_id, name) VALUES ($1, $2, $3, 'Red')`, [RED, WINES, ALICE]);
  // Alice's wine items carry every private field; none may reach a guest.
  await q(`INSERT INTO custom_list_items (list_id, user_id, name, notes, rating, price_level, status, completed_at, address, latitude, longitude, apple_place_id, type_id, type_ids, created_at)
    VALUES ($1, $2, 'Barolo 2016', 'Drank it on our anniversary at home', 9, 3, 'done', now(), '12 Home St', 41.9, -87.6, 'I0000000000WINE1', $3, ARRAY[$3]::uuid[], now() - interval '3 day'),
           ($1, $2, 'Unlabelled orange wine', NULL, NULL, NULL, 'todo', NULL, NULL, NULL, NULL, NULL, NULL, '{}', now() - interval '2 day'),
           ($1, $2, 'Hidden bottle', NULL, NULL, NULL, 'todo', NULL, NULL, NULL, NULL, NULL, NULL, '{}', now() - interval '1 day')`, [WINES, ALICE, RED]);
  await q(`INSERT INTO custom_list_items (list_id, user_id, name) VALUES ($1, $2, 'A book'), ($3, $2, 'Secret one'), ($4, $2, 'Anon one'), ($5, $2, 'Old thing'),
    ($6, $7, 'Bob beans'), ($8, $9, 'Carol book'), ($10, $11, 'Hidden user wine')`,
    [BOOKS, ALICE, PRIVATE_LIST, ANON_LIST, LEGACY, BOB_LIST, BOB, CAROL_LIST, CAROL, HIDDEN_LIST, HIDDEN]);
  // An item someone else wrote into Alice's list (the gap CP-era owner checks close) is never shown.
  await q(`ALTER TABLE custom_list_items DISABLE TRIGGER USER`);
  await q(`INSERT INTO custom_list_items (list_id, user_id, name) VALUES ($1, $2, 'Planted by someone else')`, [WINES, BOB]);
  await q(`ALTER TABLE custom_list_items ENABLE TRIGGER USER`);
  await q(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) SELECT 'custom_list_item', id, user_id, 'moderator' FROM custom_list_items WHERE name = 'Hidden bottle'`);
  await q(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('user', $1, $1, 'moderator')`, [HIDDEN]);
  await q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'pending')`, [FOLLOWER, CAROL]);
  await q(`UPDATE follows SET status = 'accepted' WHERE follower_id = $1 AND following_id = $2`, [FOLLOWER, CAROL]);
  expect((await q<{ status: string }>(`SELECT status FROM follows WHERE follower_id = $1`, [FOLLOWER]))[0].status).toBe('accepted');
  await q(`INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)`, [ALICE, BLOCKED]);
  // Official collections (CP11): three lists the editor owns, one another admin owns.
  await q(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $5, 'p1', '☕', 'private'), ($2, $5, 'p2', '☕', 'private'), ($3, $5, 'p3', '🎬', 'private'), ($4, $6, 'p4', '🎬', 'private')`,
    [PICK_OK, PICK_UNAPPROVED, PICK_DRAFT, OTHER_PICK, ADMIN, OTHER_ADMIN]);
  await q(`INSERT INTO custom_list_items (list_id, user_id, name, notes, apple_place_id, address, latitude, longitude, rating, status, completed_at, price_level)
    SELECT l, CASE WHEN l = $4 THEN $6::uuid ELSE $5::uuid END, 'Bean There', 'Bright, quiet, great pour-over.', 'I00000000000COF1', '1 Apple St', 41.9, -87.6, 9, 'done', now(), 2 FROM unnest(ARRAY[$1, $2, $3, $4]::uuid[]) l`,
    [PICK_OK, PICK_UNAPPROVED, PICK_DRAFT, OTHER_PICK, ADMIN, OTHER_ADMIN]);
  await q(`INSERT INTO custom_list_items (list_id, user_id, name, notes) VALUES ($1, $2, 'Mismatch', 'Private')`, [PICK_OK, BOB]);
  await db.exec(read('apple_maps_cache_access.sql'));
  await db.exec(read('official_collections.sql'));
  for (const [list, title, preset] of [[PICK_OK, 'Chicago - Coffee', 'coffee_shops'], [PICK_UNAPPROVED, 'Not approved', 'coffee_shops'], [PICK_DRAFT, 'A draft', 'movies']]) {
    await as(ADMIN, () => q(`SELECT save_official_collection($1, $2, 'Curated by Afiyeat.', $3, 'Chicago', 'sunrise', 1)`, [list, title, preset]));
  }
  await as(OTHER_ADMIN, () => q(`SELECT save_official_collection($1, 'Theirs', 'x', 'movies')`, [OTHER_PICK]));
  for (const l of [PICK_OK, PICK_UNAPPROVED]) await as(ADMIN, () => q(`SELECT set_official_collection_status($1, 'published')`, [l]));
  await as(OTHER_ADMIN, () => q(`SELECT set_official_collection_status($1, 'published')`, [OTHER_PICK]));
  await db.exec(SQL);
  await db.exec(SQL); // replay-safe
}, 240_000);
afterAll(async () => { await db?.close(); });

describe('nothing is visible until someone chooses it', () => {
  it('every existing profile, list and collection starts off', async () => {
    expect(await collections(null)).toEqual([]);
    expect(await guestCollection(null, PICK_OK)).toBeNull();
    expect(await search(null, 'alice')).toEqual([]);
    expect(await guestProfile(null, ALICE)).toBeNull();
    expect(await guestList(null, ALICE, WINES)).toBeNull();
    expect((await asOwner(`SELECT count(*)::int n FROM official_collections WHERE guest_visible`))[0]).toEqual({ n: 0 });
  });
});

describe('owner switches', () => {
  it('signed out can neither change nor read anyone\'s switches', async () => {
    expect(await err(as(null, () => q(`SELECT set_my_guest_profile_visibility(true)`)))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`SELECT set_my_guest_list_visibility($1, true)`, [WINES])))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`SELECT my_guest_visibility()`)))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`SELECT afiyeat_guest.set_profile_impl(true)`)))).toMatch(/permission denied/);
  });

  it('a list can be turned on only by its owner, only for a preset list shown on the profile, never an official one', async () => {
    expect(await err(setList(BOB, WINES, true))).toMatch(/not_your_list/);
    expect(await err(setList(ALICE, PRIVATE_LIST, true))).toMatch(/list_not_on_profile/);
    expect(await err(setList(ALICE, ANON_LIST, true))).toMatch(/list_not_on_profile/);
    expect(await err(setList(ALICE, LEGACY, true))).toMatch(/not_a_preset_list/);
    expect(await err(setList(ADMIN, PICK_OK, true))).toMatch(/list_not_on_profile|official_collection/);
    expect(await err(setList(ALICE, WINES, true))).toBeNull();
    expect(await err(setList(ALICE, EMPTY, true))).toBeNull();
    expect(await err(setList(ALICE, PRIVATE_LIST, false))).toBeNull(); // turning off always works
  });

  it('a list alone is not enough: the profile must opt in too', async () => {
    expect(await guestList(null, ALICE, WINES)).toBeNull();
    await setProfile(ALICE, true);
    expect(await guestList(null, ALICE, WINES)).not.toBeNull();
    // ...and a profile alone shows only the lists its owner chose.
    const p = await guestProfile(null, ALICE);
    expect((p!.lists as Json[]).map((l) => l.name)).toEqual(['Wines I love', 'Empty movies']);
  });

  it('the owner reads their own switches; nobody else\'s', async () => {
    expect(await one(ALICE, `SELECT my_guest_visibility() r`)).toEqual({ profile: true, lists: [WINES, EMPTY].sort() });
    expect(await one(BOB, `SELECT my_guest_visibility() r`)).toEqual({ profile: false, lists: [] });
    expect(await err(as(ALICE, () => q(`SELECT * FROM afiyeat_guest.list_settings`)))).toMatch(/permission denied/);
    expect(await err(as(ALICE, () => q(`SELECT * FROM afiyeat_guest.profile_settings`)))).toMatch(/permission denied/);
    expect(await err(as(ALICE, () => q(`INSERT INTO afiyeat_guest.list_settings (list_id, user_id, allow_guests) VALUES ($1, $2, true)`, [BOOKS, ALICE])))).toMatch(/permission denied/);
  });

  it('a private profile never qualifies, even with the switch on; neither does a moderated account', async () => {
    await setProfile(CAROL, true);
    await asOwner(`INSERT INTO afiyeat_guest.list_settings (list_id, user_id, allow_guests) VALUES ($1, $2, true)`, [CAROL_LIST, CAROL]);
    expect(await guestProfile(null, CAROL)).toBeNull();
    expect(await guestList(null, CAROL, CAROL_LIST)).toBeNull();
    await setProfile(HIDDEN, true);
    await setList(HIDDEN, HIDDEN_LIST, true);
    expect(await guestProfile(null, HIDDEN)).toBeNull();
    expect(await guestList(null, HIDDEN, HIDDEN_LIST)).toBeNull();
    expect(await search(null, 'hidden')).toEqual([]);
  });

  it('switches written straight into the table for ineligible lists still don\'t expose them', async () => {
    for (const l of [PRIVATE_LIST, ANON_LIST, LEGACY, BOOKS]) {
      await asOwner(`INSERT INTO afiyeat_guest.list_settings (list_id, user_id, allow_guests) VALUES ($1, $2, true) ON CONFLICT (list_id) DO UPDATE SET allow_guests = true`, [l, ALICE]);
    }
    try {
      for (const l of [PRIVATE_LIST, ANON_LIST, LEGACY]) expect(await guestList(null, ALICE, l)).toBeNull();
    } finally {
      await asOwner(`UPDATE afiyeat_guest.list_settings SET allow_guests = false WHERE list_id = ANY($1::uuid[])`, [[PRIVATE_LIST, ANON_LIST, LEGACY, BOOKS]]);
    }
  });
});

describe('what a guest receives (explicit allowlists)', () => {
  it('a profile: username, display name, avatar emoji and colour, and its eligible lists', async () => {
    const p = (await guestProfile(null, ALICE))!;
    expect(Object.keys(p).sort()).toEqual(['avatar_color', 'avatar_emoji', 'display_name', 'list_count', 'lists', 'user_id', 'username']);
    expect(p).toMatchObject({ user_id: ALICE, username: 'alice_eats', display_name: 'Alice Doğan', avatar_emoji: '🦊', list_count: 2 });
    const wines = (p.lists as Json[])[0];
    expect(Object.keys(wines).sort()).toEqual(['color', 'icon', 'item_count', 'list_id', 'name', 'preset_key']);
    // Owner-written, not moderated: Barolo and the orange wine.
    expect(wines).toEqual({ list_id: WINES, name: 'Wines I love', preset_key: 'wines', icon: '🍷', color: '#7B4FA0', item_count: 2 });
    expect(JSON.stringify(p)).not.toMatch(/private-photo|secret bio|example\.test/);
  });

  it('a list: names and safe preset metadata only - no notes, ratings, prices, statuses, dates, places or ids', async () => {
    const l = (await guestList(null, ALICE, WINES))!;
    expect(Object.keys(l).sort()).toEqual(['color', 'icon', 'item_count', 'items', 'list_id', 'name', 'owner', 'preset_key', 'user_id']);
    expect(Object.keys(l.owner as Json).sort()).toEqual(['avatar_color', 'avatar_emoji', 'display_name', 'user_id', 'username']);
    expect(l.items).toEqual([{ name: 'Barolo 2016', categories: ['Red'] }, { name: 'Unlabelled orange wine', categories: [] }]);
    const text = JSON.stringify(l);
    for (const secret of ['anniversary', 'Home St', '41.9', '-87.6', 'I0000000000WINE1', 'done', 'todo', 'Hidden bottle', 'Planted by someone else', '"rating"', '"price']) {
      expect(text).not.toContain(secret);
    }
  });

  it('an approved collection: titles, descriptions, item names and editorial notes, with a source label', async () => {
    await approve(ADMIN, PICK_OK, true);
    const list = await collections(null);
    expect(list).toEqual([{ list_id: PICK_OK, title: 'Chicago - Coffee', description: 'Curated by Afiyeat.', preset_key: 'coffee_shops', city: 'Chicago', cover: 'sunrise', item_count: 1 }]);
    const c = (await guestCollection(null, PICK_OK))!;
    expect(Object.keys(c).sort()).toEqual(['city', 'cover', 'description', 'item_count', 'items', 'list_id', 'preset_key', 'source_label', 'title']);
    expect(c.source_label).toBe('Afiyeat Picks');
    const [item] = c.items as Json[];
    expect(Object.keys(item).sort()).toEqual(['id', 'name', 'note']);
    expect(item).toMatchObject({ name: 'Bean There', note: 'Bright, quiet, great pour-over.' });
    for (const secret of ['I00000000000COF1', '1 Apple St', '41.9', 'done', 'status', ADMIN]) expect(JSON.stringify(c)).not.toContain(secret);
  });

  it('collections: only published AND approved; never drafts, unapproved ones or the editor\'s other lists', async () => {
    await approve(ADMIN, PICK_DRAFT, true); // approving a draft does not publish it
    expect((await collections(null)).map((c) => c.list_id)).toEqual([PICK_OK]);
    expect(await guestCollection(null, PICK_UNAPPROVED)).toBeNull();
    expect(await guestCollection(null, PICK_DRAFT)).toBeNull();
    expect(await guestCollection(null, OTHER_PICK)).toBeNull();
    // The editorial account has no guest profile and its lists are never reachable as user lists.
    expect(await guestProfile(null, ADMIN)).toBeNull();
    expect(await guestList(null, ADMIN, PICK_OK)).toBeNull();
    expect((await collections(null, 'coffee_shops')).length).toBe(1);
    expect(await collections(null, 'movies')).toEqual([]);
  });
});

describe('guessed and mismatched ids', () => {
  it('a list id under the wrong owner, random ids and collection ids as lists all return nothing', async () => {
    expect(await guestList(null, BOB, WINES)).toBeNull();          // real list, wrong owner
    expect(await guestList(null, ALICE, BOB_LIST)).toBeNull();     // someone else's list under Alice
    expect(await guestList(null, ALICE, id(999))).toBeNull();
    expect(await guestList(null, ALICE, PICK_OK)).toBeNull();
    expect(await guestCollection(null, WINES)).toBeNull();          // a user list as a collection
    expect(await guestProfile(null, id(998))).toBeNull();
    expect(await guestList(null, ALICE, BOOKS)).toBeNull();         // Alice's list she didn't choose
  });
});

describe('search and paging', () => {
  it('finds opted-in profiles by username or display name, case- and wildcard-safe', async () => {
    expect((await search(null, 'ALI')).map((r) => r.username)).toEqual(['alice_eats']);
    expect((await search(null, 'doğan')).map((r) => r.username)).toEqual(['alice_eats']);
    expect(await search(null, 'bob')).toEqual([]);      // not opted in
    expect(await search(null, 'carol')).toEqual([]);    // private
    expect(await search(null, '%%')).toEqual([]);
    expect(await search(null, '__')).toEqual([]);
    expect(await search(null, 'a')).toEqual([]);        // too short
    expect(await search(null, 'x'.repeat(51))).toEqual([]);
    const r = (await as(null, () => q<Json>(`SELECT * FROM guest_search_profiles('alice')`)))[0];
    expect(Object.keys(r).sort()).toEqual(['avatar_color', 'avatar_emoji', 'display_name', 'user_id', 'username']);
  });

  it('defaults to 20 rows and never returns more than 50', async () => {
    const extra = Array.from({ length: 60 }, (_, i) => id(2000 + i));
    for (const [i, u] of extra.entries()) {
      await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `many${i}@example.test`]);
      if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id) VALUES ($1)`, [u]);
      await q(`UPDATE profiles SET username = $2 WHERE user_id = $1`, [u, `many_${String(i).padStart(2, '0')}`]);
      await setProfile(u, true);
    }
    expect((await as(null, () => q(`SELECT * FROM guest_search_profiles('many')`))).length).toBe(20);
    expect((await search(null, 'many', 1000)).length).toBe(50);
    expect((await search(null, 'many', 50, 50)).length).toBe(10);
    expect((await search(null, 'many', -5, -5)).length).toBe(1);
    expect((await search(null, 'many', 20, 10_000_000)).length).toBe(0);
  });

  it('list items page too, with the total in item_count', async () => {
    const l = (await guestList(null, ALICE, WINES, 1, 1))!;
    expect(l.item_count).toBe(2);
    expect(l.items).toEqual([{ name: 'Unlabelled orange wine', categories: [] }]);
  });
});

describe('revoking takes effect on the next request', () => {
  it('list switch off, list made private or anonymous, profile switch off, profile made private, moderation', async () => {
    const visible = async () => (await guestList(null, ALICE, WINES)) !== null;
    expect(await visible()).toBe(true);
    await setList(ALICE, WINES, false); expect(await visible()).toBe(false);
    await setList(ALICE, WINES, true); expect(await visible()).toBe(true);
    await as(ALICE, () => q(`UPDATE custom_lists SET visibility = 'private' WHERE id = $1`, [WINES])); expect(await visible()).toBe(false);
    await as(ALICE, () => q(`UPDATE custom_lists SET visibility = 'anonymous' WHERE id = $1`, [WINES])); expect(await visible()).toBe(false);
    await as(ALICE, () => q(`UPDATE custom_lists SET visibility = 'profile' WHERE id = $1`, [WINES])); expect(await visible()).toBe(true);
    await setProfile(ALICE, false); expect(await visible()).toBe(false); expect(await guestProfile(null, ALICE)).toBeNull();
    await setProfile(ALICE, true); expect(await visible()).toBe(true);
    await as(ALICE, () => q(`UPDATE profiles SET is_private = true WHERE user_id = $1`, [ALICE])); expect(await visible()).toBe(false);
    expect(await search(null, 'alice')).toEqual([]);
    await as(ALICE, () => q(`UPDATE profiles SET is_private = false WHERE user_id = $1`, [ALICE])); expect(await visible()).toBe(true);
    await asOwner(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('custom_list', $1, $2, 'moderator')`, [WINES, ALICE]);
    expect(await visible()).toBe(false);
    await asOwner(`DELETE FROM moderation_hidden WHERE content_id = $1`, [WINES]); expect(await visible()).toBe(true);
  });

  it('a collection: un-approving or unpublishing hides it at once', async () => {
    await approve(ADMIN, PICK_OK, false); expect(await guestCollection(null, PICK_OK)).toBeNull();
    await approve(ADMIN, PICK_OK, true); expect(await guestCollection(null, PICK_OK)).not.toBeNull();
    await as(ADMIN, () => q(`SELECT set_official_collection_status($1, 'draft')`, [PICK_OK])); expect(await guestCollection(null, PICK_OK)).toBeNull();
    await as(ADMIN, () => q(`SELECT set_official_collection_status($1, 'published')`, [PICK_OK])); expect(await guestCollection(null, PICK_OK)).not.toBeNull();
  });
});

describe('admin approval', () => {
  it('only the editorial owner (an admin who owns the list) can approve or read the switch', async () => {
    expect(await err(approve(VIEWER, PICK_OK, true))).toMatch(/not_authorized/);
    expect(await err(as(null, () => q(`SELECT set_official_collection_guest_visibility($1, true)`, [PICK_OK])))).toMatch(/permission denied/);
    expect(await err(approve(OTHER_ADMIN, PICK_OK, false))).toMatch(/not_found/);
    expect(await err(approve(ADMIN, OTHER_PICK, true))).toMatch(/not_found/);
    expect(await one(ADMIN, `SELECT official_collection_guest_visibility($1) r`, [PICK_OK])).toBe(true);
    expect(await one(ADMIN, `SELECT official_collection_guest_visibility($1) r`, [PICK_UNAPPROVED])).toBe(false);
    expect(await one(OTHER_ADMIN, `SELECT official_collection_guest_visibility($1) r`, [PICK_OK])).toBeNull();
    expect(await err(as(VIEWER, () => q(`SELECT official_collection_guest_visibility($1)`, [PICK_OK])))).toMatch(/not_authorized/);
    const row = (await asOwner(`SELECT guest_approved_by, guest_approved_at IS NOT NULL AS stamped FROM official_collections WHERE list_id = $1`, [PICK_OK]))[0];
    expect(row).toEqual({ guest_approved_by: ADMIN, stamped: true });
  });
});

describe('signed-in people: blocks and existing access unchanged', () => {
  it('a blocked signed-in person can\'t use the guest readers to get around the block', async () => {
    expect(await guestProfile(BLOCKED, ALICE)).toBeNull();
    expect(await guestList(BLOCKED, ALICE, WINES)).toBeNull();
    expect(await search(BLOCKED, 'alice')).toEqual([]);
    // Without an account nobody can be recognised, so a blocked person signed out sees what any guest sees
    // (explained to owners in the privacy setting).
    expect(await guestList(null, ALICE, WINES)).not.toBeNull();
  });

  it('existing table access is exactly as before', async () => {
    // A signed-in stranger reads Alice's public list (and the one she didn't open to guests) as before.
    expect((await as(VIEWER, () => q(`SELECT id FROM custom_lists WHERE user_id = $1 ORDER BY name`, [ALICE]))).map((r) => r.id)).toEqual(expect.arrayContaining([WINES, BOOKS]));
    expect(await as(VIEWER, () => q(`SELECT id FROM custom_lists WHERE id = ANY($1::uuid[])`, [[PRIVATE_LIST, ANON_LIST]]))).toEqual([]);
    // The blocked person still sees none of Alice's lists through the tables.
    expect(await as(BLOCKED, () => q(`SELECT id FROM custom_lists WHERE user_id = $1`, [ALICE]))).toEqual([]);
    // Carol's accepted follower still sees her list; a stranger still doesn't.
    expect(await as(FOLLOWER, () => q(`SELECT id FROM custom_lists WHERE id = $1`, [CAROL_LIST]))).toEqual([{ id: CAROL_LIST }]);
    expect(await as(VIEWER, () => q(`SELECT id FROM custom_lists WHERE id = $1`, [CAROL_LIST]))).toEqual([]);
    // Signed-in readers of official collections (CP11) still work and still hide drafts.
    expect((await as(VIEWER, () => q<{ list_id: string }>(`SELECT list_id FROM get_official_collections(NULL)`))).map((r) => r.list_id).sort()).toEqual([PICK_OK, PICK_UNAPPROVED, OTHER_PICK].sort());
  });
});

describe('direct requests without an account', () => {
  it('can\'t read protected tables', async () => {
    for (const t of ['custom_lists', 'custom_list_items', 'custom_list_types', 'follows', 'blocked_users']) {
      const r = await err(as(null, () => q(`SELECT * FROM ${t} LIMIT 5`)));
      if (r === null) expect(await as(null, () => q(`SELECT * FROM ${t} LIMIT 5`)), t).toEqual([]);
      else expect(r, t).toMatch(/permission denied/);
    }
    expect(await err(as(null, () => q(`SELECT * FROM official_collections`)))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`SELECT * FROM afiyeat_guest.list_settings`)))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`SELECT * FROM afiyeat_guest.profile_settings`)))).toMatch(/permission denied/);
  });

  it('can\'t write anything', async () => {
    expect(await err(as(null, () => q(`INSERT INTO custom_lists (user_id, name) VALUES ($1, 'x')`, [ALICE])))).not.toBeNull();
    expect(await err(as(null, () => q(`INSERT INTO custom_list_items (list_id, user_id, name) VALUES ($1, $2, 'x')`, [WINES, ALICE])))).not.toBeNull();
    expect(await err(as(null, () => q(`UPDATE official_collections SET guest_visible = true`)))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`INSERT INTO afiyeat_guest.profile_settings (user_id, allow_guests) VALUES ($1, true)`, [BOB])))).toMatch(/permission denied/);
    expect(await err(as(null, () => q(`INSERT INTO follows (follower_id, following_id) VALUES ($1, $2)`, [ALICE, BOB])))).not.toBeNull();
    expect((await asOwner(`SELECT count(*)::int n FROM custom_lists WHERE name = 'x'`))[0]).toEqual({ n: 0 });
  });

  it('can\'t call the Apple place lookups or any non-guest reader', async () => {
    for (const fn of [`apple_place_ids_visible(ARRAY['I00000000000COF1'])`, `official_collection_place_ids(ARRAY['I00000000000COF1'])`,
      `get_official_collections(NULL)`, `get_explore_lists('all', NULL, 20, 0)`, `my_guest_visibility()`, `official_collection_guest_visibility('${PICK_OK}')`]) {
      expect(await err(as(null, () => q(`SELECT * FROM ${fn}`))), fn).toMatch(/permission denied/);
    }
  });
});

describe('CP17.1: shared links follow the guest switches', () => {
  const RESTAURANT = id(60), RECIPE = id(61), PRIVATE_RECIPE = id(62);
  const preview = (uid: string | null, type: string, pid: string) => one<Json>(uid, `SELECT get_shared_preview($1, $2) r`, [type, pid]);
  beforeAll(async () => {
    await asOwner(`UPDATE profiles SET is_private = false WHERE user_id = $1`, [ALICE]);
    await asOwner(`UPDATE custom_lists SET visibility = 'profile' WHERE id = ANY($1::uuid[])`, [[WINES, BOOKS]]);
    await asOwner(`INSERT INTO restaurants (id, user_id, name, address, latitude, longitude, apple_place_id) VALUES ($1, $2, 'Alice Diner', '12 Home St', 41.9, -87.6, 'I0000000000REST1')`, [RESTAURANT, ALICE]);
    await asOwner(`INSERT INTO recipes (id, user_id, title, is_public) VALUES ($1, $3, 'Public soup', true), ($2, $3, 'Private soup', false)`, [RECIPE, PRIVATE_RECIPE, ALICE]);
    await setProfile(ALICE, true);
    await setList(ALICE, WINES, true);
    await setList(ALICE, BOOKS, false);
  });

  it('signed out: an eligible list returns guest-safe fields only, counting only the owner\'s visible items', async () => {
    const p = (await preview(null, 'custom_list', WINES))!;
    expect(Object.keys(p).sort()).toEqual(['color', 'icon', 'id', 'item_count', 'items', 'name', 'owner', 'type']);
    expect(p.item_count).toBe(2);
    expect(p.items).toEqual([{ name: 'Barolo 2016', categories: ['Red'] }, { name: 'Unlabelled orange wine', categories: [] }]);
    expect(Object.keys(p.owner as Json).sort()).toEqual(['avatar_color', 'avatar_emoji', 'display_name', 'user_id', 'username']);
    expect(JSON.stringify(p)).not.toMatch(/Home St|41\.9|I0000|anniversary|Planted|Hidden bottle|example\.test|private-photo/);
  });

  it('signed out: no consent, the wrong kind of list, moderation or a guessed id all return nothing', async () => {
    expect(await preview(null, 'custom_list', BOOKS)).toBeNull();          // profile-visible, but no list switch (was visible before CP17.1)
    for (const l of [PRIVATE_LIST, ANON_LIST, LEGACY, BOB_LIST, CAROL_LIST, HIDDEN_LIST, PICK_OK, id(999)]) {
      expect(await preview(null, 'custom_list', l), l).toBeNull();
    }
    await setProfile(ALICE, false);
    expect(await preview(null, 'custom_list', WINES)).toBeNull();          // the profile switch matters too
    await setProfile(ALICE, true);
    await asOwner(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('custom_list', $1, $2, 'moderator')`, [WINES, ALICE]);
    expect(await preview(null, 'custom_list', WINES)).toBeNull();
    await asOwner(`DELETE FROM moderation_hidden WHERE content_type = 'custom_list' AND content_id = $1`, [WINES]);
    expect(await preview(null, 'custom_list', WINES)).not.toBeNull();
    await setList(ALICE, WINES, false);
    expect(await preview(null, 'custom_list', WINES)).toBeNull();          // revoked on the next request
    await setList(ALICE, WINES, true);
  });

  it('signed out: places need an account; explicitly public recipes still open', async () => {
    expect(await preview(null, 'restaurant', RESTAURANT)).toBeNull();
    expect((await preview(null, 'recipe', RECIPE))?.title).toBe('Public soup');
    expect(await preview(null, 'recipe', PRIVATE_RECIPE)).toBeNull();
    expect(await preview(null, 'nonsense', RECIPE)).toBeNull();
  });

  it('signed in: unchanged, including the block check', async () => {
    expect((await preview(VIEWER, 'restaurant', RESTAURANT))?.address).toBe('12 Home St');
    const list = (await preview(VIEWER, 'custom_list', BOOKS))!;          // the existing signed-in rule, no guest switch needed
    expect(list.items).toEqual([{ name: 'A book', address: null, apple_place_id: null }]);
    expect(await preview(VIEWER, 'custom_list', PRIVATE_LIST)).toBeNull();
    expect(await preview(BLOCKED, 'custom_list', WINES)).toBeNull();
    expect(await preview(BLOCKED, 'restaurant', RESTAURANT)).toBeNull();
    expect((await preview(VIEWER, 'recipe', RECIPE))?.title).toBe('Public soup');
  });
});

describe('CP17.1: collections hide moderated content', () => {
  it('a hidden item leaves the items and the count; a hidden collection list disappears everywhere', async () => {
    await approve(ADMIN, PICK_OK, true);
    const before = (await guestCollection(null, PICK_OK))!;
    await asOwner(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) SELECT 'custom_list_item', id, user_id, 'moderator' FROM custom_list_items WHERE list_id = $1`, [PICK_OK]);
    const after = (await guestCollection(null, PICK_OK))!;
    expect([before.item_count, after.item_count, (after.items as unknown[]).length]).toEqual([1, 0, 0]);
    expect((await collections(null)).find((c) => c.list_id === PICK_OK)?.item_count).toBe(0);
    await asOwner(`DELETE FROM moderation_hidden WHERE content_type = 'custom_list_item' AND content_id IN (SELECT id FROM custom_list_items WHERE list_id = $1)`, [PICK_OK]);

    await asOwner(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('custom_list', $1, $2, 'moderator')`, [PICK_OK, ADMIN]);
    expect(await guestCollection(null, PICK_OK)).toBeNull();
    expect((await collections(null)).map((c) => c.list_id)).not.toContain(PICK_OK);
    expect(await as(null, () => q(`SELECT * FROM guest_collection_presets()`))).toEqual([]);
    await asOwner(`DELETE FROM moderation_hidden WHERE content_type = 'custom_list' AND content_id = $1`, [PICK_OK]);
    expect(await guestCollection(null, PICK_OK)).not.toBeNull();
  });
});

describe('CP17.1: every collection of every preset is reachable', () => {
  const PRESETS = ['restaurants', 'drinks', 'coffee_beans', 'movies', 'stores', 'travel', 'coffee_shops', 'shows', 'books', 'concerts', 'wines', 'beers', 'bars_nightlife', 'things_to_do'];
  it('70 approved collections: server-side preset filter, chips for all 14 presets, bounded pages', async () => {
    const lists = Array.from({ length: 70 }, (_, i) => id(3000 + i));
    for (const [i, l] of lists.entries()) {
      await asOwner(`INSERT INTO custom_lists (id, user_id, name, icon, visibility) VALUES ($1, $2, $3, '☕', 'private')`, [l, ADMIN, `bulk ${i}`]);
      await asOwner(`INSERT INTO custom_list_items (list_id, user_id, name) VALUES ($1, $2, 'Something good')`, [l, ADMIN]);
      await as(ADMIN, () => q(`SELECT save_official_collection($1, $2, 'x', $3, 'Chicago', 'sunrise', $4)`, [l, `Bulk ${String(i).padStart(2, '0')}`, PRESETS[i % 14], 100 + i]));
      await as(ADMIN, () => q(`SELECT set_official_collection_status($1, 'published')`, [l]));
      await approve(ADMIN, l, true);
    }
    const chips = await as(null, () => q<{ preset_key: string; collection_count: number }>(`SELECT * FROM guest_collection_presets()`));
    expect(chips.map((c) => c.preset_key).sort()).toEqual([...PRESETS].sort());
    const total = chips.reduce((n, c) => n + c.collection_count, 0);
    expect(total).toBe(71); // 70 + PICK_OK

    const pageAll = async (preset: string | null) => {
      const seen: string[] = [];
      for (let offset = 0; ; offset += 20) {
        const page = await collections(null, preset, 20, offset);
        expect(page.length).toBeLessThanOrEqual(20);
        if (preset) expect(page.every((c) => c.preset_key === preset)).toBe(true);
        seen.push(...page.map((c) => c.list_id as string));
        if (page.length < 20) return seen;
      }
    };
    const all = await pageAll(null);
    expect(new Set(all).size).toBe(71);
    expect(all).toEqual(expect.arrayContaining(lists));
    for (const preset of PRESETS) {
      const got = await pageAll(preset);
      expect(got.length, preset).toBe(chips.find((c) => c.preset_key === preset)!.collection_count);
    }
    expect((await collections(null, null, 1000)).length).toBe(50);
  });
});

describe('how the functions are built', () => {
  it('implementations are SECURITY DEFINER with an empty search_path in the private schema; entry points are invoker', async () => {
    const fns = await asOwner<{ schema: string; name: string; definer: boolean; config: string[] | null }>(`
      SELECT n.nspname AS schema, p.proname AS name, p.prosecdef AS definer, p.proconfig AS config
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'afiyeat_guest' OR (n.nspname = 'public' AND p.proname IN ('guest_collections', 'guest_collection_presets', 'guest_collection', 'guest_search_profiles', 'guest_profile', 'guest_list',
         'my_guest_visibility', 'set_my_guest_profile_visibility', 'set_my_guest_list_visibility', 'set_official_collection_guest_visibility', 'official_collection_guest_visibility'))`);
    expect(fns.filter((f) => f.schema === 'public')).toHaveLength(11);
    for (const f of fns) {
      expect(f.config, f.name).toContain('search_path=""');
      if (f.schema === 'public') expect(f.definer, f.name).toBe(false);
      if (f.name.endsWith('_impl') || f.name.endsWith('_eligible')) expect(f.definer, f.name).toBe(true);
    }
    // anon may call exactly the six readers.
    const anon = await asOwner<{ name: string }>(`
      SELECT p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'afiyeat_guest') AND (p.proname LIKE 'guest_%' OR n.nspname = 'afiyeat_guest' OR p.proname LIKE '%guest_visibility%')
         AND has_function_privilege('anon', p.oid, 'EXECUTE') ORDER BY 1`);
    expect(anon.map((r) => r.name)).toEqual(['collection_impl', 'collection_presets_impl', 'collections_impl', 'guest_collection', 'guest_collection_presets', 'guest_collections', 'guest_list', 'guest_profile', 'guest_search_profiles', 'list_impl', 'profile_impl', 'search_profiles_impl']);
  });
});

describe('rollback', () => {
  it('removes everything guest browsing added, and guests lose access; re-applying starts everyone at off', async () => {
    await db.exec(ROLLBACK);
    await db.exec(ROLLBACK);
    expect(await err(as(null, () => q(`SELECT guest_collection($1)`, [PICK_OK])))).toMatch(/does not exist/);
    expect((await asOwner(`SELECT to_regnamespace('afiyeat_guest') AS s`))[0]).toEqual({ s: null });
    expect((await asOwner(`SELECT count(*)::int n FROM information_schema.columns WHERE table_name = 'official_collections' AND column_name LIKE 'guest_%'`))[0]).toEqual({ n: 0 });
    // Lists, items and collections are untouched.
    expect((await asOwner(`SELECT count(*)::int n FROM custom_list_items WHERE list_id = $1`, [WINES]))[0]).toEqual({ n: 4 });
    expect((await as(VIEWER, () => q(`SELECT list_id FROM get_official_collections(NULL)`))).length).toBe(73);
    // Shared links after rollback: nobody has consented any more, so signed-out list and place previews stay
    // closed (never back to the pre-CP17.1 behaviour); recipes and signed-in previews still work.
    const pv = (uid: string | null, type: string, pid: string) => one<Json>(uid, `SELECT get_shared_preview($1, $2) r`, [type, pid]);
    expect(await pv(null, 'custom_list', WINES)).toBeNull();
    expect(await pv(null, 'restaurant', id(60))).toBeNull();
    expect((await pv(null, 'recipe', id(61)))?.title).toBe('Public soup');
    expect((await pv(VIEWER, 'custom_list', WINES))?.name).toBe('Wines I love');
    expect((await pv(VIEWER, 'restaurant', id(60)))?.name).toBe('Alice Diner');
    await db.exec(SQL);
    expect(await guestProfile(null, ALICE)).toBeNull();
    expect(await collections(null)).toEqual([]);
  });
});
