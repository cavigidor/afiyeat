// @vitest-environment node
//
// CP26 / CP26.1 geographic backfill proposal (db/proposals/cp26_geo_backfill.sql), on an isolated in-process
// copy of every repository migration plus the release sequence (PGlite). Only empty fields that exist are
// filled; renamed items and details saved after the snapshot are skipped as stale; each item's field is
// processed once; a revert removes only what is untouched since the backfill, so a later choice by the
// person - even the same value - stays; nothing is reachable by app users; the owner-only export carries no
// other account's rows; the rollback refuses while anything is still applied.
// Real two-connection races are in tests/cp26GeoBackfill.pg.test.ts (run against a local Postgres 16).
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';
import { SEQUENCE } from './releaseSequence.db.test';
import { applySql } from '../scripts/geo/backfill-apply-sql';
import { dryRun, md5, proposalFile as unconfirmedPlan, readExport, type Proposal } from '../scripts/geo/backfill-dry-run';

// The owner's confirmation step (backfill-confirm.ts) marks the plan; only confirmed plans can be applied.
const proposalFile = (snapshotAt: string, ps: Proposal[]) => ({ ...unconfirmedPlan(snapshotAt, ps), confirmed: { by: 'owner (test)', at: new Date().toISOString(), count: ps.length, of: ps.length } });
import { CLASSIFIER_VERSION } from '@/lib/geo/classify';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const U = '7d000000-0000-4000-8000-0000000000f1';
const OTHER = '7d000000-0000-4000-8000-0000000000f2';
const RUN = '7d000000-0000-4000-8000-0000000000aa';
const id = (n: number) => `7d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: PGlite;
let snapshot = '';
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const NAMES: Record<string, string> = {};
const apply = (kind: string, item: string, key: string, value: string, name = NAMES[item] ?? '', run = RUN) =>
  q<{ o: string }>(`SELECT afiyeat_geo.apply_change($1, $2, $3, $4, $5, $6) o`, [run, kind, item, key, value, md5(name)]).then((r) => r[0].o);
const values = async (table: 'list' | 'restaurant', item: string) =>
  (await q<{ v: Record<string, string> }>(table === 'list'
    ? `SELECT "values" v FROM public.custom_list_item_owner_values WHERE item_id = $1`
    : `SELECT "values" v FROM public.restaurant_owner_values WHERE restaurant_id = $1`, [item]))[0]?.v ?? null;
const wait = () => new Promise((r) => setTimeout(r, 5)); // so a later save has a later now()

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
  for (const f of SEQUENCE) await db.exec(read(f));
  await db.exec(read('cp26_geo_backfill.sql'));
  await db.exec(read('cp26_geo_backfill.sql')); // a re-run must be harmless
  await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'owner@example.test'), ($2, 'other@example.test')`, [U, OTHER]);
  const restaurant = async (n: number, name: string, user = U) => {
    NAMES[id(n)] = name;
    await q(`INSERT INTO public.restaurants (id, user_id, name, status) VALUES ($1, $2, $3, 'went_to')`, [id(n), user, name]);
  };
  const item = async (n: number, list: number, name: string, user = U) => {
    NAMES[id(n)] = name;
    await q(`INSERT INTO public.custom_list_items (id, list_id, user_id, name) VALUES ($1, $2, $3, $4)`, [id(n), id(list), user, name]);
  };
  await restaurant(1, 'Anatolia Turkish Grill');
  await restaurant(2, 'Trattoria');
  await q(`INSERT INTO public.restaurant_owner_values (restaurant_id, user_id, "values") VALUES ($1, $2, '{"c_cuisine":"Italian"}')`, [id(2), U]);
  await restaurant(3, "Beirut O'Grill");
  await restaurant(4, 'Osteria');
  await q(`INSERT INTO public.restaurant_owner_values (restaurant_id, user_id, "values") VALUES ($1, $2, '{"c_cuisine":"Sardinian"}')`, [id(4), U]);
  await restaurant(5, 'Sushi Kaz');
  await restaurant(6, 'Pho Saigon');
  await q(`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ($1, $3, 'Wines', '🍷'), ($2, $3, 'Old list', '📋')`, [id(10), id(11), U]);
  await q(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ($1, $2, '[{"key":"c_region","label":"Region","type":"text"},{"key":"c_producer","label":"Producer","type":"text"},{"key":"c_country","label":"Country","type":"text"}]')`, [id(10), U]);
  await item(20, 10, 'Sassicaia');
  await item(21, 10, 'Barolo');
  await item(22, 11, 'Old wine');
  for (const n of [24, 25, 26, 27, 28, 29]) await item(n, 10, `Wine ${n}`);
  await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_producer":"Tenuta San Guido"}')`, [id(20), id(10), U]);
  await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_region":"Etna, Italy"}')`, [id(27), id(10), U]);
  // A Wines list where the person hid the Region field.
  await q(`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'Hidden region', '🍷')`, [id(12), U]);
  await q(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ($1, $2, '[{"key":"c_region","label":"Region","type":"text","hidden":true}]')`, [id(12), U]);
  await item(23, 12, 'Hidden Sassicaia');
  // Another account's Wines list: never exported for the owner.
  await q(`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ($1, $2, 'Their wines', '🍷')`, [id(13), OTHER]);
  await q(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ($1, $2, '[{"key":"c_region","label":"Region","type":"text"}]')`, [id(13), OTHER]);
  await item(30, 13, 'Their Tignanello', OTHER);
  await restaurant(31, 'Their Taverna', OTHER);
  await wait();
  snapshot = (await q<{ t: string }>(`SELECT now()::text t`))[0].t;
  await wait();
  await q(`INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by, snapshot_at) VALUES ($1, $2, 'synthetic test', 'test', $3)`, [RUN, CLASSIFIER_VERSION, snapshot]);
}, 300_000);
afterAll(async () => { await db?.close(); });

describe('applying an approved run', () => {
  it('fills only empty fields that exist, keeps other details, and never replaces a value', async () => {
    expect(await apply('restaurant', id(1), 'c_cuisine', 'Türkiye')).toBe('applied');
    expect(await apply('restaurant', id(2), 'c_cuisine', 'Türkiye')).toBe('has_value');
    expect(await apply('list_item', id(20), 'c_region', 'Tuscany, Italy')).toBe('applied');
    expect(await apply('list_item', id(21), 'c_region', 'Piedmont, Italy')).toBe('applied');
    expect(await apply('list_item', id(22), 'c_region', 'Tuscany, Italy')).toBe('no_field');
    expect(await apply('list_item', id(23), 'c_region', 'Tuscany, Italy')).toBe('no_field'); // hidden
    expect(await apply('list_item', id(27), 'c_region', 'Tuscany, Italy')).toBe('has_value');
    expect(await apply('list_item', id(99), 'c_region', 'Tuscany, Italy', 'gone')).toBe('missing');
    expect(await values('restaurant', id(1))).toEqual({ c_cuisine: 'Türkiye' });
    expect(await values('restaurant', id(2))).toEqual({ c_cuisine: 'Italian' });
    expect(await values('list', id(20))).toEqual({ c_producer: 'Tenuta San Guido', c_region: 'Tuscany, Italy' });
    expect(await values('list', id(27))).toEqual({ c_region: 'Etna, Italy' });
  });

  it('processes each item’s field once, ever', async () => {
    expect(await apply('list_item', id(20), 'c_region', 'Bordeaux, France')).toBe('already_processed');
    expect((await values('list', id(20)))!.c_region).toBe('Tuscany, Italy');
  });

  it('two fields of one item in one run: the second is not mistaken for a later edit, and both revert', async () => {
    expect(await apply('list_item', id(29), 'c_region', 'Tuscany, Italy')).toBe('applied');
    expect(await apply('list_item', id(29), 'c_country', 'Italy')).toBe('applied');
    expect(await values('list', id(29))).toEqual({ c_region: 'Tuscany, Italy', c_country: 'Italy' });
  });

  it('refuses unknown runs, missing fingerprints and malformed input', async () => {
    expect(await err(q(`SELECT afiyeat_geo.apply_change($1, 'restaurant', $2, 'c_cuisine', 'Italy', $3)`, [id(77), id(1), md5('x')]))).toMatch(/unknown backfill run/);
    expect(await err(q(`SELECT afiyeat_geo.apply_change($1, 'restaurant', $2, 'c_cuisine', 'Italy', NULL)`, [RUN, id(5)]))).toMatch(/fingerprint required/);
    expect(await err(apply('restaurant', id(1), 'c_region', 'Italy'))).toMatch(/restaurant cuisine only/);
    expect(await err(q(`INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by, snapshot_at) VALUES ($1, 'x', 'y', 'z', now() + interval '1 day')`, [id(78)]))).toMatch(/check constraint/);
  });
});

describe('stale classifications and changes since the snapshot', () => {
  it('skips an item renamed after it was classified', async () => {
    await q(`UPDATE public.restaurants SET name = 'Sushi Kaz Omakase' WHERE id = $1`, [id(5)]);
    expect(await apply('restaurant', id(5), 'c_cuisine', 'Japan', 'Sushi Kaz')).toBe('stale');
    expect(await values('restaurant', id(5))).toBeNull();
  });

  it('skips a field the person cleared on purpose after the snapshot', async () => {
    await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_region":"Somewhere"}')`, [id(24), id(10), U]);
    await q(`UPDATE public.custom_list_item_owner_values SET "values" = "values" - 'c_region' WHERE item_id = $1`, [id(24)]);
    expect(await apply('list_item', id(24), 'c_region', 'Tuscany, Italy')).toBe('stale');
    expect(await values('list', id(24))).toEqual({});
  });

  it('a value saved after the snapshot is never replaced (has_value), and other details saved since make it stale', async () => {
    await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_region":"Bolgheri, Italy"}')`, [id(25), id(10), U]);
    expect(await apply('list_item', id(25), 'c_region', 'Tuscany, Italy')).toBe('has_value');
    await q(`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES ($1, $2, $3, '{"c_producer":"Antinori"}')`, [id(26), id(10), U]);
    expect(await apply('list_item', id(26), 'c_region', 'Tuscany, Italy')).toBe('stale');
    expect(await values('list', id(25))).toEqual({ c_region: 'Bolgheri, Italy' });
  });
});

describe('reverting never removes a later choice', () => {
  it('removes only values untouched since the backfill; a later edit - even choosing the same value - stays', async () => {
    // id(21): the person changed the region. id(20): the person re-chose exactly the backfilled value.
    // id(1): untouched. id(29): two fields, untouched.
    await q(`UPDATE public.custom_list_item_owner_values SET "values" = "values" || '{"c_region":"Bolgheri, Italy"}' WHERE item_id = $1`, [id(21)]);
    await q(`UPDATE public.custom_list_item_owner_values SET "values" = "values" || '{"c_region":"Tuscany, Italy"}' WHERE item_id = $1`, [id(20)]);
    expect(await err(db.exec(read('cp26_geo_backfill_rollback.sql')))).toMatch(/revert their runs first/);
    const [r] = await q<{ reverted: number; kept_changed: number }>(`SELECT * FROM afiyeat_geo.revert_run($1)`, [RUN]);
    expect(r).toEqual({ reverted: 3, kept_changed: 2 });
    expect(await values('restaurant', id(1))).toBeNull();
    expect(await values('list', id(29))).toEqual({});
    expect(await values('list', id(21))).toEqual({ c_region: 'Bolgheri, Italy' });
    expect(await values('list', id(20))).toEqual({ c_producer: 'Tenuta San Guido', c_region: 'Tuscany, Italy' });
    // Reverting again changes nothing.
    expect((await q(`SELECT * FROM afiyeat_geo.revert_run($1)`, [RUN]))[0]).toEqual({ reverted: 0, kept_changed: 0 });
  });
});

describe('the owner-only export (scripts/geo/export-owner-eligible.sql)', () => {
  const exportFor = async (owner: string) => {
    const sql = readFileSync(new URL('../scripts/geo/export-owner-eligible.sql', import.meta.url), 'utf8')
      .replace(/^\\set .*$/m, '')
      .replace(/:'owner'/g, `'${owner}'`).replace(/:'salt'/g, "'synthetic-salt'");
    let out: unknown = null;
    const results = await db.exec(sql);
    for (const r of results) if (r.rows[0] && 'export' in r.rows[0]) out = (r.rows[0] as { export: unknown }).export;
    return readExport(typeof out === 'string' ? out : JSON.stringify(out));
  };

  it('returns only the owner’s eligible items, with permitted details and a snapshot time, read-only', async () => {
    await q(`UPDATE public.custom_list_items SET notes = 'private note' WHERE id = $1`, [id(21)]);
    const { rows, snapshotAt } = await exportFor(U);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.has(id(22))).toBe(false); // list without the field
    expect(byId.has(id(23))).toBe(false); // field hidden
    expect(byId.has(id(30))).toBe(false); // another account's item
    expect(byId.has(id(31))).toBe(false); // another account's restaurant
    expect(byId.get(id(20))).toMatchObject({ kind: 'list_item', preset: 'wines', name: 'Sassicaia', values: { c_producer: 'Tenuta San Guido' } });
    expect(byId.get(id(2))).toMatchObject({ kind: 'restaurant', preset: 'restaurants', values: { c_cuisine: 'Italian' } });
    expect(JSON.stringify(rows)).not.toMatch(/private note|owner@example|other@example|Their/);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(['account', 'id', 'kind', 'name', 'preset', 'values']);
      expect(r.account).toMatch(/^[0-9a-f]{32}$/); // a salted hash, not the account id
    }
    expect(new Set(rows.map((r) => r.account)).size).toBe(1);
    expect(Date.parse(snapshotAt)).toBeGreaterThan(0);
    const { report } = dryRun(rows);
    expect(report.totals.eligible).toBe(rows.length);
    // The export runs in a read-only transaction that is rolled back.
    expect(readFileSync(new URL('../scripts/geo/export-owner-eligible.sql', import.meta.url), 'utf8')).toMatch(/BEGIN TRANSACTION READ ONLY;[\s\S]*ROLLBACK;/);
  });

  it('the other account exports only its own items', async () => {
    const { rows } = await exportFor(OTHER);
    expect(rows.map((r) => r.name).sort()).toEqual(['Their Taverna', 'Their Tignanello']);
  });
});

describe('the generated apply file', () => {
  const RUN2 = '7d000000-0000-4000-8000-0000000000bb';
  it('applies approved proposals in one transaction, is harmless to run again, and skips what changed', async () => {
    const plan = proposalFile(new Date(Date.now() - 1000).toISOString(), [
      { kind: 'restaurant', id: id(3), field: 'c_cuisine', value: 'Lebanon', reason: 'r', nameMd5: md5(NAMES[id(3)]) },
      { kind: 'restaurant', id: id(4), field: 'c_cuisine', value: 'Italy', reason: 'r', nameMd5: md5(NAMES[id(4)]) },
      { kind: 'restaurant', id: id(6), field: 'c_cuisine', value: 'Vietnam', reason: 'r', nameMd5: md5('Pho Saigon (old name)') },
    ]);
    const sql = applySql(plan, { id: RUN2, scope: 'synthetic test', approvedBy: 'PM and owner (test)' });
    await db.exec(sql);
    await db.exec(sql);
    expect(await q(`SELECT outcome, count(*)::int n FROM afiyeat_geo.backfill_changes WHERE run_id = $1 GROUP BY outcome ORDER BY outcome`, [RUN2]))
      .toEqual([{ outcome: 'applied', n: 1 }, { outcome: 'has_value', n: 1 }, { outcome: 'stale', n: 1 }]);
    expect(await values('restaurant', id(4))).toEqual({ c_cuisine: 'Sardinian' });
    expect(await values('restaurant', id(6))).toBeNull();
    expect((await q<{ reverted: number }>(`SELECT * FROM afiyeat_geo.revert_run($1)`, [RUN2]))[0].reverted).toBe(1);
  });

  it('refuses stale plans, malformed or duplicate proposals, and a run without an approved scope', () => {
    const run = { id: RUN2, scope: 'x', approvedBy: 'y' };
    const p = { kind: 'list_item' as const, id: id(1), field: 'c_region', value: 'Tuscany, Italy', reason: 'r', nameMd5: md5('x') };
    const fresh = (ps: typeof p[]) => proposalFile(new Date().toISOString(), ps);
    expect(() => applySql({ ...fresh([p]), classifier: 'cp26-rules-1' }, run)).toThrow(/stale plan: made by classifier/);
    expect(() => applySql(proposalFile(new Date(Date.now() - 8 * 86_400_000).toISOString(), [p]), run)).toThrow(/older than 7 days/);
    expect(() => applySql(proposalFile(new Date(Date.now() + 86_400_000).toISOString(), [p]), run)).toThrow(/future/);
    expect(() => applySql(fresh([{ ...p, id: 'nope' }]), run)).toThrow(/malformed/);
    expect(() => applySql(fresh([{ ...p, field: 'c_notes' }]), run)).toThrow(/malformed/);
    expect(() => applySql(fresh([{ ...p, nameMd5: '' }]), run)).toThrow(/malformed/);
    expect(() => applySql(fresh([p, p]), run)).toThrow(/duplicate/);
    expect(() => applySql(fresh([p]), { ...run, scope: ' ' })).toThrow(/approved scope/);
    expect(() => applySql([p] as never, run)).toThrow(/format 2/);
    expect(() => applySql(unconfirmedPlan(new Date().toISOString(), [p]), run)).toThrow(/not confirmed/);
    expect(() => applySql({ ...fresh([p]), method: undefined }, run)).toThrow(/rules-only/);
    expect(applySql(fresh([{ ...p, value: "Hawke's Bay, New Zealand" }]), run)).toContain("'Hawke''s Bay, New Zealand'");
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
