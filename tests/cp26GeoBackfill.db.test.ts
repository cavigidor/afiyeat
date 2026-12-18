// @vitest-environment node
//
// CP26 geographic backfill proposal (db/proposals/cp26_geo_backfill.sql), on an isolated in-process copy of
// every repository migration plus the release sequence (PGlite). Only empty fields that exist are filled;
// each item's field is processed once; a run reverts exactly what it wrote and keeps what people changed;
// nothing is reachable by app users; the rollback refuses while anything is still applied.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';
import { SEQUENCE } from './releaseSequence.db.test';
import { applySql } from '../scripts/geo/backfill-apply-sql';
import { dryRun } from '../scripts/geo/backfill-dry-run';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const U = '7d000000-0000-4000-8000-000000000001';
const RUN = '7d000000-0000-4000-8000-0000000000aa';
const id = (n: number) => `7d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const apply = (kind: string, item: string, key: string, value: string) =>
  q<{ o: string }>(`SELECT afiyeat_geo.apply_change($1, $2, $3, $4, $5) o`, [RUN, kind, item, key, value]).then((r) => r[0].o);

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
  for (const f of SEQUENCE) await db.exec(read(f));
  await db.exec(read('cp26_geo_backfill.sql'));
  await db.exec(read('cp26_geo_backfill.sql')); // a re-run must be harmless
  await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'owner@example.test')`, [U]);
  // Two restaurants (one with a cuisine already), a Wines list with a Region field, a list without it.
  await q(`INSERT INTO public.restaurants (id, user_id, name, status) VALUES ($1, $3, 'Anatolia Turkish Grill', 'went_to'), ($2, $3, 'Trattoria', 'went_to')`, [id(1), id(2), U]);
  await q(`INSERT INTO public.restaurant_owner_values (restaurant_id, user_id, "values") VALUES ($1, $2, '{"c_cuisine":"Italian"}')`, [id(2), U]);
  await q(`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ($1, $3, 'Wines', '🍷'), ($2, $3, 'Old list', '📋')`, [id(10), id(11), U]);
  await q(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ($1, $2, '[{"key":"c_region","label":"Region","type":"text"},{"key":"c_producer","label":"Producer","type":"text"}]')`, [id(10), U]);
  await q(`INSERT INTO public.custom_list_items (id, list_id, user_id, name) VALUES ($1, $4, $6, 'Sassicaia'), ($2, $4, $6, 'Barolo'), ($3, $5, $6, 'Old wine')`, [id(20), id(21), id(22), id(10), id(11), U]);
  await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_producer":"Tenuta San Guido"}')`, [id(20), id(10), U]);
  // A Wines list where the person hid the Region field.
  await q(`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'Hidden region', '🍷')`, [id(12), U]);
  await q(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ($1, $2, '[{"key":"c_region","label":"Region","type":"text","hidden":true}]')`, [id(12), U]);
  await q(`INSERT INTO public.custom_list_items (id, list_id, user_id, name) VALUES ($1, $2, $3, 'Hidden Sassicaia')`, [id(23), id(12), U]);
  await q(`INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by) VALUES ($1, 'cp26-rules-1', 'synthetic test', 'test')`, [RUN]);
}, 300_000);
afterAll(async () => { await db?.close(); });

describe('applying an approved run', () => {
  it('fills only empty fields that exist, keeps other details, and never replaces a value', async () => {
    expect(await apply('restaurant', id(1), 'c_cuisine', 'Türkiye')).toBe('applied');
    expect(await apply('restaurant', id(2), 'c_cuisine', 'Türkiye')).toBe('has_value');
    expect(await apply('list_item', id(20), 'c_region', 'Tuscany, Italy')).toBe('applied');
    expect(await apply('list_item', id(21), 'c_region', 'Piedmont, Italy')).toBe('applied');
    expect(await apply('list_item', id(22), 'c_region', 'Tuscany, Italy')).toBe('no_field');
    expect(await apply('list_item', id(99), 'c_region', 'Tuscany, Italy')).toBe('missing');
    expect((await q(`SELECT "values" v FROM public.restaurant_owner_values WHERE restaurant_id = $1`, [id(2)]))[0].v).toEqual({ c_cuisine: 'Italian' });
    expect((await q(`SELECT "values" v FROM public.custom_list_item_owner_values WHERE item_id = $1`, [id(20)]))[0].v).toEqual({ c_producer: 'Tenuta San Guido', c_region: 'Tuscany, Italy' });
  });

  it('leaves a field the person hid alone', async () => {
    expect(await apply('list_item', id(23), 'c_region', 'Tuscany, Italy')).toBe('no_field');
    expect(await q(`SELECT 1 FROM public.custom_list_item_owner_values WHERE item_id = $1`, [id(23)])).toEqual([]);
  });

  it('processes each item’s field once, ever', async () => {
    expect(await apply('list_item', id(20), 'c_region', 'Bordeaux, France')).toBe('already_processed');
    expect((await q(`SELECT "values" ->> 'c_region' r FROM public.custom_list_item_owner_values WHERE item_id = $1`, [id(20)]))[0].r).toBe('Tuscany, Italy');
  });

  it('refuses unknown runs and malformed input', async () => {
    expect(await err(q(`SELECT afiyeat_geo.apply_change($1, 'restaurant', $2, 'c_cuisine', 'Italy')`, [id(77), id(1)]))).toMatch(/unknown backfill run/);
    expect(await err(apply('restaurant', id(1), 'c_region', 'Italy'))).toMatch(/restaurant cuisine only/);
  });
});

describe('reverting', () => {
  it('removes what the run wrote, keeps what the person changed since, and records both', async () => {
    await q(`UPDATE public.custom_list_item_owner_values SET "values" = "values" || '{"c_region":"Bolgheri, Italy"}' WHERE item_id = $1`, [id(21)]);
    expect(await err(db.exec(read('cp26_geo_backfill_rollback.sql')))).toMatch(/revert their runs first/);
    const [r] = await q<{ reverted: number; kept_changed: number }>(`SELECT * FROM afiyeat_geo.revert_run($1)`, [RUN]);
    expect(r).toEqual({ reverted: 2, kept_changed: 1 });
    expect(await q(`SELECT 1 FROM public.restaurant_owner_values WHERE restaurant_id = $1`, [id(1)])).toEqual([]);
    expect((await q(`SELECT "values" v FROM public.custom_list_item_owner_values WHERE item_id = $1`, [id(20)]))[0].v).toEqual({ c_producer: 'Tenuta San Guido' });
    expect((await q(`SELECT "values" ->> 'c_region' r FROM public.custom_list_item_owner_values WHERE item_id = $1`, [id(21)]))[0].r).toBe('Bolgheri, Italy');
  });
});

describe('the read-only export in BACKFILL.md', () => {
  it('returns only eligible items with permitted details, and feeds the dry run', async () => {
    const md = readFileSync(new URL('../docs/release/cp26/BACKFILL.md', import.meta.url), 'utf8');
    const sql = /```sql\n([\s\S]*?)```/.exec(md)![1].replace(/:'salt'/g, "'synthetic-salt'");
    await q(`UPDATE public.custom_list_items SET notes = 'private note' WHERE id = $1`, [id(21)]);
    const [{ json_agg: rows }] = await q<{ json_agg: { kind: string; id: string; account: string; preset: string; name: string; values: Record<string, unknown> }[] }>(sql);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.has(id(22))).toBe(false); // list without the field
    expect(byId.has(id(23))).toBe(false); // field hidden
    expect(byId.get(id(20))).toMatchObject({ kind: 'list_item', preset: 'wines', name: 'Sassicaia', values: { c_producer: 'Tenuta San Guido' } });
    expect(byId.get(id(2))).toMatchObject({ kind: 'restaurant', preset: 'restaurants', values: { c_cuisine: 'Italian' } });
    expect(JSON.stringify(rows)).not.toMatch(/private note|owner@example/);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(['account', 'id', 'kind', 'name', 'preset', 'values']);
      expect(r.account).toMatch(/^[0-9a-f]{32}$/); // a salted hash, not the account id
    }
    const { report } = dryRun(rows as Parameters<typeof dryRun>[0]);
    expect(report.totals.eligible).toBe(rows.length);
  });
});

describe('the generated apply file', () => {
  const RUN2 = '7d000000-0000-4000-8000-0000000000bb';
  it('applies approved proposals in one transaction, and is harmless to run again', async () => {
    await q(`INSERT INTO public.restaurants (id, user_id, name, status) VALUES ($1, $3, 'Beirut O''Grill', 'went_to'), ($2, $3, 'Osteria', 'went_to')`, [id(3), id(4), U]);
    await q(`INSERT INTO public.restaurant_owner_values (restaurant_id, user_id, "values") VALUES ($1, $2, '{"c_cuisine":"Sardinian"}')`, [id(4), U]);
    const sql = applySql([
      { kind: 'restaurant', id: id(3), field: 'c_cuisine', value: 'Lebanon' },
      { kind: 'restaurant', id: id(4), field: 'c_cuisine', value: 'Italy' },
    ], { id: RUN2, scope: 'synthetic test', approvedBy: 'PM and owner (test)' });
    await db.exec(sql);
    await db.exec(sql);
    expect(await q(`SELECT outcome, count(*)::int n FROM afiyeat_geo.backfill_changes WHERE run_id = $1 GROUP BY outcome ORDER BY outcome`, [RUN2]))
      .toEqual([{ outcome: 'applied', n: 1 }, { outcome: 'has_value', n: 1 }]);
    expect((await q(`SELECT "values" v FROM public.restaurant_owner_values WHERE restaurant_id = $1`, [id(4)]))[0].v).toEqual({ c_cuisine: 'Sardinian' });
    expect((await q<{ reverted: number }>(`SELECT * FROM afiyeat_geo.revert_run($1)`, [RUN2]))[0].reverted).toBe(1);
  });

  it('refuses malformed or duplicate proposals, and a run without an approved scope', () => {
    const run = { id: RUN2, scope: 'x', approvedBy: 'y' };
    expect(() => applySql([{ kind: 'restaurant', id: 'nope', field: 'c_cuisine', value: 'Italy' }], run)).toThrow(/malformed/);
    expect(() => applySql([{ kind: 'list_item', id: id(1), field: 'c_notes', value: 'Italy' }], run)).toThrow(/malformed/);
    const p = { kind: 'list_item' as const, id: id(1), field: 'c_region', value: 'Tuscany, Italy' };
    expect(() => applySql([p, p], run)).toThrow(/duplicate/);
    expect(() => applySql([p], { ...run, scope: ' ' })).toThrow(/approved scope/);
    expect(applySql([{ ...p, value: "Hawke's Bay, New Zealand" }], run)).toContain("'Hawke''s Bay, New Zealand'");
  });
});

describe('access', () => {
  it('app users can’t reach any of it', async () => {
    for (const role of ['anon', 'authenticated']) {
      const e = await err(db.exec(`SET ROLE ${role}; SELECT * FROM afiyeat_geo.backfill_changes;`));
      await db.exec('RESET ROLE');
      expect(e, role).toMatch(/permission denied/);
      const f = await err(db.exec(`SET ROLE ${role}; SELECT afiyeat_geo.revert_run('${RUN}');`));
      await db.exec('RESET ROLE');
      expect(f, role).toMatch(/permission denied/);
    }
  });

  it('rolls back once nothing is applied', async () => {
    expect(await err(db.exec(read('cp26_geo_backfill_rollback.sql')))).toBeNull();
    expect((await q(`SELECT to_regnamespace('afiyeat_geo') n`))[0].n).toBeNull();
  });
});
