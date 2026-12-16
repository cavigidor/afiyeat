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
async function copy({
  who = A, viewer = who, kind = 'restaurants', source = null, items = restaurants.slice(3),
  request = id(250), target = null, partner = B, name = target ? null : 'NYC Food Trip', revisions,
}: { who?: string | null; viewer?: string | null; kind?: string; source?: string | null; items?: string[];
  request?: string; target?: string | null; partner?: string; name?: string | null; revisions?: Record<string, string | null> } = {}) {
  const table = kind === 'restaurants' ? 'restaurants' : kind === 'personal' ? 'custom_list_items' : 'shared_list_items';
  const timestamps = await q<{ id: string; updated_at: string | null }>(`SELECT id, updated_at FROM public.${table} WHERE id=ANY($1)`, [items]);
  const expected = revisions ?? Object.fromEntries(items.map((item) => [item, timestamps.find((row) => row.id === item)?.updated_at ?? null]));
  return as(who, async () => (await q<{ result: Receipt }>(
    'SELECT public.copy_selected_shared_items($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) result',
    [viewer, kind, source, items, request, target, partner, name, JSON.stringify(expected)],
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

  it('counts rows edited after review as unavailable without copying newer content', async () => {
    const stale = restaurants[1];
    const review = { items: [stale], revisions: { [stale]: '2000-01-01T00:00:00Z' }, request: id(256) };
    expect(await copy({ ...review, target: TARGET })).toMatchObject({ added: 0, alreadyPresent: 0, unavailable: 1 });
    await expect(copy({ ...review, request: id(266) })).rejects.toThrow(/No shared list/);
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
