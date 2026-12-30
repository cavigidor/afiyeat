// @vitest-environment node
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const id = (n: number) => `24000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = id(1), B = id(2), C = id(3), TARGET = id(10), OUTSIDE = id(11), PERSONAL = id(12);
const restaurants = Array.from({ length: 25 }, (_, i) => id(100 + i));
let db: PGlite;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
async function as<T>(who: string | null, run: () => Promise<T>) {
  await db.exec(`SET ROLE ${who ? 'authenticated' : 'anon'}; SELECT set_config('request.jwt.claim.sub', '${who ?? ''}', false)`);
  try { return await run(); }
  finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false)"); }
}

type Receipt = { listId: string; added: number; alreadyPresent: number; unavailable: number; reused?: boolean };
type Options = {
  who?: string | null; viewer?: string | null; kind?: string; source?: string | null; items?: string[];
  request?: string; target?: string | null; partner?: string; name?: string | null; version?: string;
};
function inputs({ who = A, viewer = who, kind = 'restaurants', source = null, items = restaurants.slice(3),
  target = null, partner = B, name = target ? null : 'NYC Food Trip' }: Options) {
  return { who, viewer, kind, source, items, target, partner, name };
}
async function review(options: Options = {}) {
  const { who, viewer, kind, source, items, target, partner, name } = inputs(options);
  return as(who, async () => (await q<{ result: import('../src/lib/copySelectedItems').CopyReview }>(
    'SELECT public.review_selected_shared_items($1,$2,$3,$4,$5,$6,$7) result',
    [viewer, kind, source, items, target, partner, name],
  ))[0].result);
}
async function copy(options: Options = {}) {
  const { who, viewer, kind, source, items, target, partner, name } = inputs(options);
  const version = options.version ?? (await review(options)).version;
  return as(who, async () => (await q<{ result: Receipt }>(
    'SELECT public.copy_selected_shared_items($1,$2,$3,$4,$5,$6,$7,$8,$9::text) result',
    [viewer, kind, source, items, options.request ?? id(250), target, partner, name, version],
  ))[0].result);
}

beforeAll(async () => {
  db = await replayMigrations();
  for (const account of [A, B, C]) await q('INSERT INTO auth.users (id,email) VALUES ($1,$2)', [account, `${account}@example.test`]);
  for (const [i, restaurant] of restaurants.entries()) await q(`
    INSERT INTO public.restaurants(id,user_id,name,status,notes,address,apple_place_id)
    VALUES ($1,$2,$3,$4,'private note','private address',$5)
  `, [restaurant, A, `Cafe ${i + 1}`, i === 24 ? 'went_to' : 'to_go', i === 4 ? 'apple-demo-1' : null]);
  await q("INSERT INTO public.shared_lists (id,name,user_a,user_b) VALUES ($1,'Dinner',$3,$4),($2,'Foreign',$4,$5)", [TARGET, OUTSIDE, A, B, C]);
  await q("INSERT INTO public.custom_lists (id,user_id,name,icon) VALUES ($1,$2,'Books','📚')", [PERSONAL, A]);
  await q("INSERT INTO public.custom_list_types (id,list_id,user_id,name) VALUES ($1,$2,$3,'Food books')", [id(31), PERSONAL, A]);
  await q("INSERT INTO public.custom_list_statuses (id,list_id,user_id,name) VALUES ($1,$2,$3,'Reading')", [id(32), PERSONAL, A]);
  await q("INSERT INTO public.custom_list_items (id,list_id,user_id,name,status,status_id,type_ids) VALUES ($1,$2,$3,'A book','todo',$4,ARRAY[$5::uuid])", [id(30), PERSONAL, A, id(32), id(31)]);
  for (const file of ['shared_lists_v2.sql', 'cp24_selected_shared_items.sql', 'cp24_selected_shared_items.sql']) {
    await db.exec(readFileSync(new URL(`../db/proposals/${file}`, import.meta.url), 'utf8'));
  }
}, 120_000);
afterAll(async () => { await db?.close(); });

describe('CP24 copy on the isolated database', () => {
  it('copies exactly 22 items, preserves the original, and never copies history or private details', async () => {
    const receipt = await copy();
    expect(receipt).toMatchObject({ added: 22, alreadyPresent: 0, unavailable: 0 });
    const copied = await q<{ name: string; status: string; notes: string | null; address: string | null; visited_at: string | null; rating: number | null }>(
      'SELECT name,status,notes,address,visited_at,rating FROM public.shared_list_items WHERE list_id=$1', [receipt.listId]);
    expect(copied).toHaveLength(22);
    expect(copied.map(({ name }) => name).sort()).toEqual(Array.from({ length: 22 }, (_, i) => `Cafe ${i + 4}`).sort());
    expect(copied.filter(({ status }) => status === 'went_to')).toEqual([expect.objectContaining({ name: 'Cafe 25' })]);
    expect(copied.every(({ notes, address, visited_at, rating }) => !notes && !address && !visited_at && !rating)).toBe(true);
    expect(await q("SELECT id FROM public.restaurants WHERE user_id=$1 AND notes='private note'", [A])).toHaveLength(25);
  });

  it('reviews and copies owned folders on fresh grants without exposing another owner’s folder', async () => {
    const ownFolder = id(280), foreignFolder = id(281);
    await q("INSERT INTO public.folders(id,user_id,name,color) VALUES ($1,$3,'Owned category','#123456'),($2,$4,'Foreign category','#234567')", [ownFolder, foreignFolder, A, B]);
    await q("UPDATE public.restaurants SET folder_ids=ARRAY[$1::uuid,$2::uuid] WHERE id=$3", [ownFolder, foreignFolder, restaurants[0]]);
    await db.exec("REVOKE SELECT, UPDATE ON public.folders FROM authenticated; REVOKE UPDATE ON public.restaurants FROM authenticated;");
    const options = { items: [restaurants[0]], request: id(282), name: 'Owned categories only' };
    const plan = await review(options);
    expect(plan.items[0].category_map).toEqual([{ name: 'Owned category', targetName: 'Owned category', targetId: null }]);
    expect(await as(B, () => q('SELECT afiyeat_bulk.owned_restaurant_folder_names($1) AS names', [restaurants[0]]))).toEqual([{ names: [] }]);
    const [privileges] = await q(`SELECT has_table_privilege('authenticated','public.folders','SELECT') AS folders,
      has_table_privilege('authenticated','public.restaurants','UPDATE') AS restaurant_update,
      has_function_privilege('anon','afiyeat_bulk.lock_owned_restaurants(uuid[])','EXECUTE') AS anon_lock`);
    expect(privileges).toEqual({ folders: false, restaurant_update: false, anon_lock: false });
    const result = await copy({ ...options, version: plan.version });
    expect(await q("SELECT name FROM public.shared_list_types WHERE list_id=$1", [result.listId])).toEqual([{ name: 'Owned category' }]);
  });

  it('reuses a lost-response receipt only for the exact submission, including after a new request ID', async () => {
    const first = await copy();
    expect(await copy({ request: id(251), items: restaurants.slice(3).reverse() })).toMatchObject({ listId: first.listId, reused: true });
    await expect(copy({ items: restaurants.slice(4) })).rejects.toThrow(/previous share/);
    const other = await copy({ items: restaurants.slice(4), request: id(252) });
    expect(other.listId).not.toEqual(first.listId);
    expect(other.added).toBe(21);
  });

  it('copies a preset, an in-progress status, and selected categories by meaning/name', async () => {
    const result = await copy({ kind: 'personal', source: PERSONAL, items: [id(30)], request: id(253), name: 'Books to share' });
    const [row] = await q(`
      SELECT l.icon, i.status, s.meaning, c.name
      FROM public.shared_lists l JOIN public.shared_list_items i ON i.list_id=l.id
        JOIN public.shared_list_statuses s ON i.status_id=s.id
        JOIN public.shared_list_types c ON c.id=ANY(i.type_ids) WHERE l.id=$1
    `, [result.listId]);
    expect(row).toEqual({ icon: '📚', status: 'to_go', meaning: 'other', name: 'Food books' });
  });

  it('reports already present and unavailable separately and never overwrites a partner’s row', async () => {
    await q("INSERT INTO public.shared_list_items (list_id,added_by,name,apple_place_id,notes) VALUES ($1,$2,'Partner label','apple-demo-1','Keep me')", [TARGET, B]);
    const partial = { items: [restaurants[0], restaurants[4], id(400)], target: TARGET, request: id(254) };
    expect(await copy(partial)).toMatchObject({ added: 1, alreadyPresent: 1, unavailable: 1 });
    expect(await copy(partial)).toMatchObject({ added: 1, alreadyPresent: 1, unavailable: 1, reused: true });
    expect(await copy({ ...partial, request: id(255) })).toMatchObject({ added: 0, alreadyPresent: 2, unavailable: 1 });
    expect(await q("SELECT notes FROM public.shared_list_items WHERE list_id=$1 AND name='Partner label'", [TARGET])).toEqual([{ notes: 'Keep me' }]);
  });

  it('rejects edited rows in both create and add until the user reviews again', async () => {
    const stale = restaurants[1];
    const create = { items: [stale], request: id(256) };
    const add = { ...create, target: TARGET, request: id(266) };
    const originalCreate = await review(create);
    const originalAdd = await review(add);
    await q("UPDATE public.restaurants SET name='Changed after review' WHERE id=$1", [stale]);
    for (const [options, plan] of [[create, originalCreate], [add, originalAdd]] as const) {
      await expect(copy({ ...options, version: plan.version })).rejects.toThrow(/reviewed selection/);
    }
    expect(await q("SELECT id FROM public.shared_list_items WHERE name='Changed after review'")).toEqual([]);
    expect((await review(add)).items[0].name).toBe('Changed after review');
    const updated = await review(add);
    expect(await copy({ ...add, version: updated.version })).toMatchObject({ added: 1 });
    await q("UPDATE public.restaurants SET name='Changed again' WHERE id=$1", [stale]);
    // A lost response can still be recovered by resubmitting the original snapshot.
    expect(await copy({ ...add, version: updated.version })).toMatchObject({ added: 1, reused: true });
  });

  it('uses current CP23 personal meanings after moves, despite legacy values and reordered statuses', async () => {
    await q(`INSERT INTO public.custom_list_statuses (id,list_id,user_id,name,sort_order)
      VALUES ($1,$4,$5,'  WaNt   To Read  ',20),($2,$4,$5,' Finished ',0),($3,$4,$5,'Loved it',1)`, [id(33), id(34), id(35), PERSONAL, A]);
    await q(`INSERT INTO public.custom_list_items (id,list_id,user_id,name,status,status_id)
      VALUES ($1,$5,$6,'Wishlist moved back','done',$7),($2,$5,$6,'Finished after move','todo',$7),
             ($3,$5,$6,'Ambiguous edited status','done',$8),($4,$5,$6,'Legacy without status','done',NULL)`,
      [id(36), id(37), id(38), id(39), PERSONAL, A, id(33), id(35)]);
    await as(A, () => q('UPDATE public.custom_list_items SET status_id=$1 WHERE id=$2', [id(34), id(37)]));
    const options = { kind: 'personal', source: PERSONAL, items: [id(36), id(37), id(38), id(39)], request: id(265), name: 'Status copies' };
    const plan = await review(options);
    expect(plan.items.map(({ meaning }) => meaning)).toEqual(['wish', 'done', 'other', 'done']);
    const result = await copy({ ...options, version: plan.version });
    const rows = await q(`SELECT i.name, s.meaning, i.status, i.visited_at FROM public.shared_list_items i
      JOIN public.shared_list_statuses s ON s.id=i.status_id WHERE i.list_id=$1 ORDER BY i.name`, [result.listId]);
    expect(rows).toEqual([
      { name: 'Ambiguous edited status', meaning: 'other', status: 'to_go', visited_at: null },
      { name: 'Finished after move', meaning: 'done', status: 'went_to', visited_at: null },
      { name: 'Legacy without status', meaning: 'done', status: 'went_to', visited_at: null },
      { name: 'Wishlist moved back', meaning: 'wish', status: 'to_go', visited_at: null },
    ]);
  });

  it('shows missing status and category mappings and does not silently fall back to a wishlist', async () => {
    const books = id(51);
    await q("INSERT INTO public.shared_lists (id,name,user_a,user_b,icon) VALUES ($1,'Shared books',$2,$3,'📚')", [books, A, B]);
    const options = { kind: 'personal', source: PERSONAL, target: books, items: [id(30)], request: id(267) };
    const missing = await review(options);
    expect(missing.items).toEqual([expect.objectContaining({ meaning: 'other', target_label: null,
      category_map: [expect.objectContaining({ name: 'Food books', targetName: null })] })]);
    expect(await copy({ ...options, version: missing.version })).toMatchObject({ added: 0, unavailable: 1 });
    await q("INSERT INTO public.shared_list_statuses (id,list_id,user_id,name,meaning) VALUES ($1,$2,$3,'In progress','other')", [id(52), books, A]);
    const available = await review(options);
    expect(available.items[0].target_label).toBe('In progress');
    expect(await copy({ ...options, version: available.version, request: id(268) })).toMatchObject({ added: 1, unavailable: 0 });
    expect(await q("SELECT status_id,type_ids,visited_at FROM public.shared_list_items WHERE list_id=$1", [books]))
      .toEqual([{ status_id: id(52), type_ids: [], visited_at: null }]);
  });

  it('invalidates confirmation when status mappings, category labels or list identity change without editing selected items', async () => {
    const books = id(61);
    await q("INSERT INTO public.shared_lists (id,name,user_a,user_b,icon) VALUES ($1,'Book reviews',$2,$3,'📚')", [books, A, B]);
    await q("INSERT INTO public.shared_list_statuses (id,list_id,user_id,name,meaning) VALUES ($1,$2,$3,'Reading','other')", [id(62), books, A]);
    await q("INSERT INTO public.shared_list_types (id,list_id,user_id,name,color) VALUES ($1,$2,$3,'Food books','#123456')", [id(63), books, A]);
    const options = { kind: 'personal', source: PERSONAL, target: books, items: [id(30)], request: id(269) };
    const before = await review(options);
    expect(before.items[0].category_map[0].targetName).toBe('Food books');
    await q("UPDATE public.shared_list_statuses SET name='In progress' WHERE id=$1", [id(62)]);
    await expect(copy({ ...options, version: before.version })).rejects.toThrow(/reviewed selection/);
    const renamedStatus = await review(options);
    await q("UPDATE public.custom_list_types SET name='Cookbooks' WHERE id=$1", [id(31)]);
    await expect(copy({ ...options, version: renamedStatus.version })).rejects.toThrow(/reviewed selection/);
    const renamedCategory = await review(options);
    await q("UPDATE public.shared_lists SET name='Different book list', show_location=false WHERE id=$1", [books]);
    await expect(copy({ ...options, version: renamedCategory.version })).rejects.toThrow(/reviewed selection/);
    const renamedList = await review(options);
    await q("UPDATE public.custom_lists SET show_location=false WHERE id=$1", [PERSONAL]);
    await expect(copy({ ...options, version: renamedList.version })).rejects.toThrow(/reviewed selection/);
    expect(await q('SELECT id FROM public.shared_list_items WHERE list_id=$1', [books])).toEqual([]);
    expect(await copy(options)).toMatchObject({ added: 1 });
  });

  it('fails atomically for stale create selections and denies wrong viewers, destinations, and blocked membership', async () => {
    await expect(copy({ who: null })).rejects.toThrow(/permission denied/);
    await expect(copy({ viewer: B })).rejects.toThrow(/unavailable/);
    await expect(copy({ target: OUTSIDE, request: id(257) })).rejects.toThrow(/unavailable/);
    await expect(copy({ items: [restaurants[0], id(400)], name: 'Must not exist', request: id(258) })).rejects.toThrow(/No shared list/);
    expect(await q("SELECT id FROM public.shared_lists WHERE name='Must not exist'")).toEqual([]);
    await q('INSERT INTO public.blocked_users (blocker_id,blocked_id) VALUES ($1,$2)', [B, A]);
    try {
      await expect(copy({ target: TARGET, request: id(259) })).rejects.toThrow(/unavailable/);
      await expect(copy()).rejects.toThrow(/unavailable/);
      await expect(copy({ kind: 'shared', source: OUTSIDE, request: id(260), partner: C })).rejects.toThrow(/source list/);
    } finally { await q('DELETE FROM public.blocked_users WHERE blocker_id=$1 AND blocked_id=$2', [B, A]); }
  });
});
