// @vitest-environment node
//
// CP15.1 shared lists V2: db/proposals/shared_lists_v2.sql on every repository migration, applied to a
// database that already has shared lists and items (as production does). Both members, an unrelated
// account, signed out; an older build's reads and writes; status meaning vs label; categories; private
// photos and their storage paths; moderation hiding; membership and added-by can't be reassigned; rollback.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const SQL = read('shared_lists_v2.sql');
const id = (n: number) => `5a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = id(1), B = id(2), STRANGER = id(3);
const LIST = id(10), OTHER_LIST = id(11);
const ITEM_TOGO = id(20), ITEM_BEEN = id(21), ITEM_OTHER = id(22), ITEM_NULL = id(23);
const VISITED = '2025-05-04T18:30:00+00:00';

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const statusesOf = (list: string) =>
  q<{ id: string; name: string; meaning: string; sort_order: number }>(`SELECT id, name, meaning, sort_order FROM shared_list_statuses WHERE list_id = $1 ORDER BY sort_order NULLS LAST, name`, [list]);
const item = (itemId: string) =>
  q<{ status: string; status_id: string; visited_at: string | null; type_ids: string[]; name: string; added_by: string; rating: number | null; notes: string | null }>(
    `SELECT status, status_id, visited_at, type_ids, name, added_by, rating, notes FROM shared_list_items WHERE id = $1`, [itemId]).then((r) => r[0]);

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;`);
  for (const u of [A, B, STRANGER]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `s${u.slice(-2)}`]);
  }
  // Production-like state BEFORE the proposal: two lists, items in both legacy statuses, a visit date.
  await q(`INSERT INTO shared_lists (id, name, user_a, user_b) VALUES ($1, 'Date night', $3, $4), ($2, 'Strangers', $4, $5)`, [LIST, OTHER_LIST, A, B, STRANGER]);
  await q(`INSERT INTO shared_list_items (id, list_id, added_by, name, status, rating, price_level, notes, visited_at, address) VALUES
    ($1, $4, $5, 'Saffron', 'to_go', NULL, 2, 'Ask for the window', NULL, '1 Main St'),
    ($2, $4, $6, 'Elske', 'went_to', 9, 3, 'Anniversary', $7, NULL),
    ($3, $8, $6, 'Elsewhere', 'to_go', NULL, NULL, NULL, NULL, NULL)`, [ITEM_TOGO, ITEM_BEEN, ITEM_OTHER, LIST, A, B, VISITED, OTHER_LIST]);
  await q(`INSERT INTO shared_list_item_comments (list_id, item_id, user_id, comment) VALUES ($1, $2, $3, 'Yes!')`, [LIST, ITEM_TOGO, B]).catch(() => undefined);
  await q("INSERT INTO shared_list_items (id, list_id, added_by, name, status) VALUES ($1, $2, $3, 'History unknown', 'went_to')", [ITEM_NULL, LIST, A]);
  await db.exec(SQL);
  await db.exec(SQL); // safe twice
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('existing shared lists after the change', () => {
  it('keep every item, id, value and visit date; get To Go / Been There placed by their legacy status', async () => {
    const st = await statusesOf(LIST);
    expect(st.map((s) => [s.name, s.meaning])).toEqual([['To Go', 'wish'], ['Been There', 'done']]);
    const togo = await item(ITEM_TOGO), been = await item(ITEM_BEEN);
    expect(togo).toMatchObject({ status: 'to_go', status_id: st[0].id, visited_at: null, notes: 'Ask for the window', type_ids: [] });
    expect(been).toMatchObject({ status: 'went_to', status_id: st[1].id, rating: 9, notes: 'Anniversary' });
    expect(new Date(been.visited_at!).toISOString()).toBe(new Date(VISITED).toISOString());
    expect((await q(`SELECT count(*)::int n FROM shared_list_items`))[0].n).toBe(4);
    expect((await q(`SELECT count(*)::int n FROM shared_list_statuses WHERE list_id = $1`, [LIST]))[0].n).toBe(2); // not doubled by the second run
  });

  it('preserves a historical null through backfill, old edits, and completed-status moves', async () => {
    const [fourthStatus] = await q<{ id: string }>(
      "INSERT INTO shared_list_statuses (list_id, user_id, name, meaning) VALUES ($1, $2, 'Done again', 'done') RETURNING id",
      [LIST, A],
    );
    expect((await item(ITEM_NULL)).visited_at).toBeNull();
    await as(A, () => q("UPDATE shared_list_items SET name = 'Older edit', status = 'went_to', visited_at = now() WHERE id = $1", [ITEM_NULL]));
    await as(B, () => q("UPDATE shared_list_items SET status_id = $2 WHERE id = $1", [ITEM_NULL, fourthStatus.id]));
    expect((await item(ITEM_NULL)).visited_at).toBeNull();
    await q('DELETE FROM shared_list_statuses WHERE id = $1', [fourthStatus.id]);
    await q('DELETE FROM shared_list_items WHERE id = $1', [ITEM_NULL]);
  });

  it('preserves hidden values on older-client writes and lets visible fields be cleared', async () => {
    await q('UPDATE shared_lists SET show_notes=false, show_price=false, show_location=false, show_rating=false WHERE id=$1', [LIST]);
    await as(B, () => q('UPDATE shared_list_items SET notes=NULL, address=NULL, price_level=NULL, rating=NULL WHERE id IN ($1, $2)', [ITEM_TOGO, ITEM_BEEN]));
    expect(await item(ITEM_TOGO)).toMatchObject({ notes: 'Ask for the window' });
    expect(await item(ITEM_BEEN)).toMatchObject({ rating: 9 });
    expect((await q('SELECT address, price_level FROM shared_list_items WHERE id=$1', [ITEM_TOGO]))[0]).toEqual({ address: '1 Main St', price_level: 2 });
    await q('UPDATE shared_lists SET show_notes=true, show_price=true, show_location=true, show_rating=true WHERE id=$1', [LIST]);
  });

  it('default customization matches what shared lists showed before (no photos until turned on)', async () => {
    expect((await q(`SELECT icon, show_location, show_price, show_rating, show_notes, show_photos FROM shared_lists WHERE id = $1`, [LIST]))[0])
      .toEqual({ icon: '🍽️', show_location: true, show_price: true, show_rating: true, show_notes: true, show_photos: false });
  });
});

describe('who can see and change what', () => {
  it('both members read and change the shared configuration; an unrelated account and signed-out callers can\'t', async () => {
    for (const m of [A, B]) {
      expect((await as(m, () => statusesOf(LIST))).length).toBe(2);
    }
    expect(await as(STRANGER, () => statusesOf(LIST))).toEqual([]);
    expect(await err(as(null, () => statusesOf(LIST)))).toMatch(/permission denied/);
    expect(await err(as(STRANGER, () => q(`INSERT INTO shared_list_statuses (list_id, user_id, name, meaning) VALUES ($1, $2, 'Hack', 'wish')`, [LIST, STRANGER])))).toMatch(/row-level security/);
    expect(await err(as(STRANGER, () => q(`INSERT INTO shared_list_types (list_id, user_id, name) VALUES ($1, $2, 'Hack')`, [LIST, STRANGER])))).toMatch(/row-level security/);
    // A's rename is what B sees.
    await as(A, () => q(`UPDATE shared_lists SET name = 'Date nights', icon = '🍷', show_photos = true WHERE id = $1`, [LIST]));
    expect((await as(B, () => q(`SELECT name, icon, show_photos FROM shared_lists WHERE id = $1`, [LIST])))[0]).toEqual({ name: 'Date nights', icon: '🍷', show_photos: true });
    await as(A, () => q(`UPDATE shared_lists SET icon = '🍽️' WHERE id = $1`, [LIST]));
  });

  it('membership can\'t be reassigned, and neither can who added an item or which list it\'s on', async () => {
    expect(await err(as(A, () => q(`UPDATE shared_lists SET user_b = $2 WHERE id = $1`, [LIST, STRANGER])))).toMatch(/members of a shared list can't be changed/);
    expect(await err(as(A, () => q(`UPDATE shared_list_items SET added_by = $2 WHERE id = $1`, [ITEM_BEEN, A])))).toMatch(/Who added an item can't be changed/);
    expect(await err(as(B, () => q(`UPDATE shared_list_items SET list_id = $2 WHERE id = $1`, [ITEM_BEEN, OTHER_LIST])))).toMatch(/can't be moved/);
    expect((await item(ITEM_BEEN)).added_by).toBe(B);
  });
});

describe('statuses: label vs meaning', () => {
  it('renaming keeps the meaning and every item\'s completion as it was', async () => {
    const [wish, done] = await statusesOf(LIST);
    await as(B, () => q(`UPDATE shared_list_statuses SET name = 'Loved it' WHERE id = $1`, [done.id]));
    expect(await item(ITEM_BEEN)).toMatchObject({ status: 'went_to', status_id: done.id });
    await as(A, () => q(`UPDATE shared_list_statuses SET name = 'Bucket list' WHERE id = $1`, [wish.id]));
    expect(await item(ITEM_TOGO)).toMatchObject({ status: 'to_go', status_id: wish.id });
  });

  it('adding, reordering and choosing statuses; the legacy column follows the meaning', async () => {
    const [wish] = await statusesOf(LIST);
    const maybe = (await as(A, () => q<{ id: string }>(`INSERT INTO shared_list_statuses (list_id, user_id, name, meaning, sort_order) VALUES ($1, $2, 'Maybe', 'other', 5) RETURNING id`, [LIST, A])))[0].id;
    const tried = (await as(B, () => q<{ id: string }>(`INSERT INTO shared_list_statuses (list_id, user_id, name, meaning, sort_order) VALUES ($1, $2, 'Tried once', 'done', 6) RETURNING id`, [LIST, B])))[0].id;
    await as(A, () => q(`UPDATE shared_list_statuses SET sort_order = 0 WHERE id = $1`, [maybe]));
    await as(A, () => q(`UPDATE shared_list_statuses SET sort_order = 1 WHERE id = $1`, [wish.id]));
    expect((await statusesOf(LIST))[0].name).toBe('Maybe');
    await as(B, () => q(`UPDATE shared_list_items SET status_id = $2 WHERE id = $1`, [ITEM_TOGO, tried]));
    const moved = await item(ITEM_TOGO);
    expect(moved).toMatchObject({ status: 'went_to', status_id: tried });
    expect(moved.visited_at).not.toBeNull(); // entering "done" stamps a date when there's none
    const stamped = moved.visited_at;
    await as(B, () => q(`UPDATE shared_list_items SET status_id = $2 WHERE id = $1`, [ITEM_TOGO, maybe]));
    expect(await item(ITEM_TOGO)).toMatchObject({ status: 'to_go', status_id: maybe, visited_at: stamped }); // never cleared
    await as(B, () => q(`UPDATE shared_list_items SET status_id = $2 WHERE id = $1`, [ITEM_TOGO, wish.id]));
  });

  it('changing a meaning on purpose updates the legacy value of its items', async () => {
    const maybe = (await statusesOf(LIST)).find((s) => s.name === 'Maybe')!;
    const extra = (await as(A, () => q<{ id: string }>(`INSERT INTO shared_list_items (list_id, added_by, name, status_id) VALUES ($1, $2, 'Pizza', $3) RETURNING id`, [LIST, A, maybe.id])))[0].id;
    expect((await item(extra)).status).toBe('to_go');
    await as(A, () => q(`UPDATE shared_list_statuses SET meaning = 'done' WHERE id = $1`, [maybe.id]));
    expect((await item(extra)).status).toBe('went_to');
    await as(A, () => q(`UPDATE shared_list_statuses SET meaning = 'other' WHERE id = $1`, [maybe.id]));
    expect((await item(extra)).status).toBe('to_go');
    await as(A, () => q(`DELETE FROM shared_list_items WHERE id = $1`, [extra]));
  });

  it('deleting a status moves its items to another with the same meaning; the last "want to" or "done" can\'t go', async () => {
    const st = await statusesOf(LIST);
    const tried = st.find((s) => s.name === 'Tried once')!, loved = st.find((s) => s.name === 'Loved it')!;
    const wish = st.find((s) => s.meaning === 'wish')!;
    await as(A, () => q(`UPDATE shared_list_items SET status_id = $2 WHERE id = $1`, [ITEM_BEEN, tried.id]));
    await as(B, () => q(`DELETE FROM shared_list_statuses WHERE id = $1`, [tried.id]));
    expect(await item(ITEM_BEEN)).toMatchObject({ status_id: loved.id, status: 'went_to' });
    expect(await err(as(A, () => q(`DELETE FROM shared_list_statuses WHERE id = $1`, [loved.id])))).toMatch(/at least one "done" status/);
    expect(await err(as(A, () => q(`DELETE FROM shared_list_statuses WHERE id = $1`, [wish.id])))).toMatch(/at least one "want to" status/);
    expect(await err(as(A, () => q(`UPDATE shared_list_statuses SET meaning = 'other' WHERE id = $1`, [wish.id])))).toMatch(/at least one "want to"/);
  });

  it('a status or category from another list can\'t be used', async () => {
    const foreign = (await statusesOf(OTHER_LIST))[0].id;
    expect(await err(as(A, () => q(`UPDATE shared_list_items SET status_id = $2 WHERE id = $1`, [ITEM_TOGO, foreign])))).toMatch(/status from another list/);
    const foreignCat = (await q<{ id: string }>(`INSERT INTO shared_list_types (list_id, user_id, name) VALUES ($1, $2, 'Theirs') RETURNING id`, [OTHER_LIST, B]))[0].id;
    expect(await err(as(A, () => q(`UPDATE shared_list_items SET type_ids = ARRAY[$2]::uuid[] WHERE id = $1`, [ITEM_TOGO, foreignCat])))).toMatch(/category from another list/);
  });
});

describe('categories', () => {
  it('create, order, assign; filter by one or none', async () => {
    const pizza = (await as(A, () => q<{ id: string }>(`INSERT INTO shared_list_types (list_id, user_id, name, icon, sort_order) VALUES ($1, $2, 'Pizza', '🍕', 0) RETURNING id`, [LIST, A])))[0].id;
    await as(B, () => q(`INSERT INTO shared_list_types (list_id, user_id, name, sort_order) VALUES ($1, $2, 'Thai', 1)`, [LIST, B]));
    await as(B, () => q(`UPDATE shared_list_items SET type_ids = ARRAY[$2]::uuid[] WHERE id = $1`, [ITEM_TOGO, pizza]));
    expect((await as(A, () => q(`SELECT name FROM shared_list_types WHERE list_id = $1 ORDER BY sort_order`, [LIST]))).map((r) => r.name)).toEqual(['Pizza', 'Thai']);
    expect((await as(A, () => q(`SELECT id FROM shared_list_items WHERE list_id = $1 AND $2 = ANY(type_ids)`, [LIST, pizza]))).length).toBe(1);
    expect((await as(A, () => q(`SELECT id FROM shared_list_items WHERE list_id = $1 AND cardinality(type_ids) = 0`, [LIST]))).length).toBe(1);
    // Deleting a category takes it off its items (no stale reference blocks a later edit).
    const temp = (await as(A, () => q<{ id: string }>(`INSERT INTO shared_list_types (list_id, user_id, name) VALUES ($1, $2, 'Temp') RETURNING id`, [LIST, A])))[0].id;
    await as(A, () => q(`UPDATE shared_list_items SET type_ids = ARRAY[$2, $3]::uuid[] WHERE id = $1`, [ITEM_TOGO, pizza, temp]));
    await as(B, () => q(`DELETE FROM shared_list_types WHERE id = $1`, [temp]));
    expect((await item(ITEM_TOGO)).type_ids).toEqual([pizza]);
    await as(B, () => q(`UPDATE shared_list_items SET notes = notes WHERE id = $1`, [ITEM_TOGO]));
  });
});

describe('older builds and the website keep working', () => {
  it('an old insert (status only) lands in the matching status, with its visit date', async () => {
    const [n] = await as(A, () => q<{ id: string }>(`INSERT INTO shared_list_items (list_id, added_by, name, status, visited_at) VALUES ($1, $2, 'Old app place', 'went_to', $3) RETURNING id`, [LIST, A, VISITED]));
    const row = await item(n.id);
    expect((await statusesOf(LIST)).find((s) => s.id === row.status_id)!.meaning).toBe('done');
    expect(new Date(row.visited_at!).toISOString()).toBe(new Date(VISITED).toISOString());
    await as(A, () => q(`DELETE FROM shared_list_items WHERE id = $1`, [n.id]));
  });

  it('an old "mark visited" on an item already in a custom done status keeps that status; on a wish it moves', async () => {
    const st = await statusesOf(LIST);
    const loved = st.find((s) => s.name === 'Loved it')!;
    // Already done (Loved it): old client sends went_to again with its own date -> nothing collapses.
    await as(B, () => q(`UPDATE shared_list_items SET status = 'went_to', visited_at = visited_at WHERE id = $1`, [ITEM_BEEN]));
    expect((await item(ITEM_BEEN)).status_id).toBe(loved.id);
    // A wish -> first done status, preserving any date from a previous visit.
    const previous = (await item(ITEM_TOGO)).visited_at ?? VISITED;
    await as(A, () => q(`UPDATE shared_list_items SET status = 'went_to', visited_at = $2 WHERE id = $1`, [ITEM_TOGO, VISITED]));
    const r = await item(ITEM_TOGO);
    expect(r.status_id).toBe(st.filter((s) => s.meaning === 'done')[0].id);
    await as(A, () => q(`UPDATE shared_list_items SET status = 'to_go' WHERE id = $1`, [ITEM_TOGO]));
    expect(new Date((await item(ITEM_TOGO)).visited_at!).toISOString()).toBe(new Date(previous).toISOString()); // kept
  });

  it('an old edit (name, rating, notes) never touches categories or the custom status', async () => {
    const before = await item(ITEM_TOGO);
    await as(A, () => q(`UPDATE shared_list_items SET name = 'Saffron Grill', rating = 8, notes = 'Window seat' WHERE id = $1`, [ITEM_TOGO]));
    const after = await item(ITEM_TOGO);
    expect(after).toMatchObject({ name: 'Saffron Grill', rating: 8, status_id: before.status_id, type_ids: before.type_ids });
  });

  it('a list created by an old build gets its two statuses automatically', async () => {
    const [l] = await as(A, () => q<{ id: string }>(`INSERT INTO shared_lists (name, user_a, user_b) VALUES ('From an old phone', $1, $2) RETURNING id`, [A, B]));
    expect((await as(B, () => statusesOf(l.id))).map((s) => s.meaning)).toEqual(['wish', 'done']);
    // Deleting the whole list still works (the status guard steps aside).
    await as(B, () => q(`INSERT INTO shared_list_items (list_id, added_by, name) VALUES ($1, $2, 'x')`, [l.id, B]));
    expect(await err(as(A, () => q(`DELETE FROM shared_lists WHERE id = $1`, [l.id])))).toBeNull();
    expect(await q(`SELECT 1 FROM shared_list_statuses WHERE list_id = $1`, [l.id])).toEqual([]);
  });
});

describe('private shared photos', () => {
  const path = (list: string, itemId: string, f = 'a.jpg') => `${list}/${itemId}/${f}`;
  const url = (p: string) => `https://x.supabase.co/storage/v1/object/public/shared-list-images/${p}`;

  it('members can store and read an item\'s photos; others can\'t, not even by guessing the path', async () => {
    await q('UPDATE shared_lists SET show_photos=true WHERE id=$1', [LIST]);
    await as(A, () => q(`INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('shared-list-images', $1, $2)`, [path(LIST, ITEM_BEEN), A]));
    await as(A, () => q(`INSERT INTO shared_list_item_images (item_id, list_id, user_id, image_url) VALUES ($1, $2, $3, $4)`, [ITEM_BEEN, LIST, A, url(path(LIST, ITEM_BEEN))]));
    expect((await as(B, () => q(`SELECT name FROM storage.objects WHERE bucket_id = 'shared-list-images'`))).length).toBe(1);
    expect((await as(B, () => q(`SELECT id FROM shared_list_item_images WHERE item_id = $1`, [ITEM_BEEN]))).length).toBe(1);
    expect(await as(STRANGER, () => q(`SELECT name FROM storage.objects WHERE bucket_id = 'shared-list-images'`))).toEqual([]);
    expect(await as(STRANGER, () => q(`SELECT id FROM shared_list_item_images`))).toEqual([]);
    expect(await err(as(STRANGER, () => q(`INSERT INTO storage.objects (bucket_id, name) VALUES ('shared-list-images', $1)`, [path(LIST, ITEM_BEEN, 'x.jpg')])))).toMatch(/row-level security/);
    expect(await err(as(null, () => q(`SELECT name FROM storage.objects WHERE bucket_id = 'shared-list-images'`)))).not.toBeNull();
    // The bucket is private.
    expect((await q(`SELECT public FROM storage.buckets WHERE id = 'shared-list-images'`))[0].public).toBe(false);
  });

  it('paths must be <list>/<item>/<file> of that list; records must point inside it', async () => {
    expect(await err(as(A, () => q(`INSERT INTO storage.objects (bucket_id, name) VALUES ('shared-list-images', $1)`, [path(OTHER_LIST, ITEM_OTHER)])))).toMatch(/row-level security/);
    expect(await err(as(A, () => q(`INSERT INTO storage.objects (bucket_id, name) VALUES ('shared-list-images', $1)`, [path(LIST, ITEM_OTHER)])))).toMatch(/row-level security/);
    expect(await err(as(A, () => q(`INSERT INTO storage.objects (bucket_id, name) VALUES ('shared-list-images', 'not-a-uuid/x/y.jpg')`)))).toMatch(/row-level security/);
    expect(await err(as(A, () => q(`INSERT INTO shared_list_item_images (item_id, list_id, user_id, image_url) VALUES ($1, $2, $3, 'https://elsewhere/x.jpg')`, [ITEM_BEEN, LIST, A])))).toMatch(/row-level security|must point/);
    expect(await err(as(A, () => q(`INSERT INTO shared_list_item_images (item_id, list_id, user_id, image_url) VALUES ($1, $2, $3, $4)`, [ITEM_BEEN, LIST, B, url(path(LIST, ITEM_BEEN, 'b.jpg'))])))).toMatch(/row-level security|must point/); // as someone else
  });

  it('at most five photos per item', async () => {
    for (let i = 0; i <= 4; i++) {
      const key = path(LIST, ITEM_BEEN, `${i}.jpg`);
      const upload = as(B, () => q("INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('shared-list-images', $1, $2)", [key, B]));
      if (i < 4) {
        await upload;
        await as(B, () => q('INSERT INTO shared_list_item_images (item_id, list_id, user_id, image_url) VALUES ($1, $2, $3, $4)', [ITEM_BEEN, LIST, B, url(key)]));
      } else {
        expect(await err(upload)).toMatch(/row-level security/);
        await q("INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('shared-list-images', $1, $2)", [key, B]);
        expect(await err(as(B, () => q('INSERT INTO shared_list_item_images (item_id, list_id, user_id, image_url) VALUES ($1, $2, $3, $4)', [ITEM_BEEN, LIST, B, url(key)])))).toMatch(/up to 5 photos/);
      }
    }
  });

  it('photos of a moderation-hidden item are hidden from the other member too', async () => {
    await q(`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('shared_list_item', $1, $2, 'moderator')`, [ITEM_BEEN, B]);
    expect(await as(A, () => q(`SELECT id FROM shared_list_item_images WHERE item_id = $1`, [ITEM_BEEN]))).toEqual([]);
    expect(await as(A, () => q(`SELECT name FROM storage.objects WHERE bucket_id = 'shared-list-images'`))).toEqual([]);
    // The person who added it still sees their own (as for the item itself).
    expect((await as(B, () => q(`SELECT id FROM shared_list_item_images WHERE item_id = $1`, [ITEM_BEEN]))).length).toBe(5);
    await q(`DELETE FROM moderation_hidden WHERE content_id = $1`, [ITEM_BEEN]);
  });
});

describe('conversion and cleanup receipts', () => {
  it('copies one complete snapshot, preserves mapped history and categories, and returns the same IDs on retry', async () => {
    const source = id(60), done = id(61), wish = id(62), other = id(63), category = id(64);
    const completed = id(66), wishlist = id(67), ambiguous = id(68);
    await q("INSERT INTO custom_lists (id, user_id, name) VALUES ($1,$2,'Personal')", [source, A]);
    await q("INSERT INTO custom_list_statuses (id, list_id, user_id, name, sort_order) VALUES ($1,$4,$5,'Done',0),($2,$4,$5,'Wishlist',1),($3,$4,$5,'Someday',2)", [done, wish, other, source, A]);
    await q("INSERT INTO custom_list_types (id, list_id, user_id, name) VALUES ($1,$2,$3,'Dinner')", [category, source, A]);
    await q(`INSERT INTO custom_list_items (id,list_id,user_id,name,status_id,completed_at,address,latitude,apple_place_id,notes,rating,type_id) VALUES
      ($1,$4,$5,'Old visit',$6,$10,'Apple address',42,'apple-id','private note',8,$9),
      ($2,$4,$5,'Wishlist',$7,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
      ($3,$4,$5,'Ambiguous',$8,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`, [completed, wishlist, ambiguous, source, A, done, wish, other, category, VISITED]);
    const inputs = [source, B, 'Shared Snapshot', JSON.stringify({ [done]: 'done', [wish]: 'wish', [other]: 'other' })];
    const convert = () => q<{ result: { listId: string; items: Record<string, string>; reused: boolean } }>(
      'SELECT convert_personal_to_shared_list($1,$2,$3,$4,false) AS result', inputs,
    );
    expect(await err(as(STRANGER, convert))).toMatch(/unavailable/);
    expect(await err(as(A, () => q("SELECT convert_personal_to_shared_list($1,$2,$3,'{}',false)", inputs.slice(0,3))))).toMatch(/status mapping/);
    const [{ result }] = await as(A, convert);
    expect((await as(A, convert))[0].result).toEqual({ ...result, reused: true });
    expect((await item(result.items[completed])).status).toBe('went_to');
    expect(new Date((await item(result.items[completed])).visited_at!).toISOString()).toBe(new Date(VISITED).toISOString());
    expect(await item(result.items[wishlist])).toMatchObject({ status: 'to_go', visited_at: null });
    expect(await item(result.items[ambiguous])).toMatchObject({ status: 'to_go', visited_at: null });
    expect((await q('SELECT address, latitude, apple_place_id, notes, rating FROM shared_list_items WHERE id=$1', [result.items[completed]]))[0])
      .toEqual({ address: null, latitude: null, apple_place_id: 'apple-id', notes: null, rating: null });
    expect((await q("SELECT name FROM shared_list_types WHERE id = ANY((SELECT type_ids FROM shared_list_items WHERE id=$1)::uuid[])", [result.items[completed]]))[0].name).toBe('Dinner');
    expect((await q('SELECT notes FROM custom_list_items WHERE id=$1', [completed]))[0].notes).toBe('private note');
  });

  it('keeps photo cleanup transactional and revokes signing on block or hide', async () => {
    await q('INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1,$2)', [A, B]);
    expect(await as(B, () => q("SELECT name FROM storage.objects WHERE bucket_id='shared-list-images'"))).toEqual([]);
    await q('DELETE FROM blocked_users WHERE blocker_id=$1 AND blocked_id=$2', [A, B]);

    const [photo] = await q<{ id: string; name: string }>('SELECT id, public.shared_photo_key(image_url) AS name FROM shared_list_item_images WHERE item_id=$1 LIMIT 1', [ITEM_BEEN]);
    await db.exec('BEGIN');
    await q('DELETE FROM shared_list_item_images WHERE id=$1', [photo.id]);
    expect(await q('SELECT path FROM shared_photo_cleanup WHERE path=$1', [photo.name])).toHaveLength(1);
    await db.exec('ROLLBACK');
    expect(await q('SELECT path FROM shared_photo_cleanup WHERE path=$1', [photo.name])).toHaveLength(0);
    await as(B, () => q('DELETE FROM shared_list_item_images WHERE id=$1', [photo.id]));
    expect(await q('SELECT path FROM shared_photo_cleanup WHERE path=$1', [photo.name])).toHaveLength(1);
    expect(await as(A, () => q('SELECT name FROM storage.objects WHERE name=$1', [photo.name]))).toHaveLength(0);
  });
});

describe('rollback (before use only)', () => {
  it('removes the additions and keeps every list, item, legacy status and visit date', async () => {
    const before = await q(`SELECT id, name, status, visited_at, rating, notes FROM shared_list_items ORDER BY id`);
    await db.exec(read('shared_lists_v2_rollback.sql'));
    expect(await q(`SELECT id, name, status, visited_at, rating, notes FROM shared_list_items ORDER BY id`)).toEqual(before);
    expect((await q(`SELECT to_regclass('public.shared_list_statuses') r`))[0].r).toBeNull();
    // Re-applying works again.
    await db.exec(SQL);
    expect((await statusesOf(LIST)).length).toBe(2);
  });
});
