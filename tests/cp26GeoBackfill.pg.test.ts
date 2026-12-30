// @vitest-environment node
//
// CP26.1 geographic backfill: real races between the backfill and the person, on a REAL throwaway Postgres
// (two connections; never a hosted project). Skipped unless CP26_PG_URL is set; run it with
//   PG_BIN=/usr/lib/postgresql/16/bin supabase/tests/geo-backfill/run.sh
// Each case starts the person's change or the backfill first, proves the other one is really waiting on
// it (pg_stat_activity shows a lock wait), then lets it finish - and checks the person's value always wins.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationScripts } from './fixtures/replayMigrations';
import { SEQUENCE } from './releaseSequence.db.test';
import { md5 } from '../scripts/geo/backfill-dry-run';
import { CLASSIFIER_VERSION } from '@/lib/geo/classify';

type Sql = import('postgres').Sql;
const URL_ = process.env.CP26_PG_URL;
const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const U = '7e000000-0000-4000-8000-0000000000f1';
const RUN = '7e000000-0000-4000-8000-0000000000aa';
const id = (n: number) => `7e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let a: Sql; // the person (the app's writes)
let b: Sql; // the operator (the backfill)
let watch: Sql;

const waitingOnLock = async (app: string) => {
  for (let i = 0; i < 200; i++) {
    const [r] = await watch`SELECT count(*)::int n FROM pg_stat_activity WHERE application_name = ${app} AND wait_event_type = 'Lock'`;
    if (r.n > 0) return true;
    await new Promise((res) => setTimeout(res, 25));
  }
  return false;
};
const regionOf = async (item: string) => (await watch`SELECT "values" ->> 'c_region' r FROM public.custom_list_item_owner_values WHERE item_id = ${item}`)[0]?.r ?? null;
const apply = (item: string, value: string, name: string) =>
  b`SELECT afiyeat_geo.apply_change(${RUN}, 'list_item', ${item}, 'c_region', ${value}, ${md5(name)}) o`.then((r) => r[0].o as string);

describe.skipIf(!URL_)('backfill races on a real Postgres', { timeout: 20_000 }, () => {
  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    const setup = postgres(URL_!, { max: 1, onnotice: () => undefined });
    for (const m of migrationScripts()) await setup.unsafe(m.sql).simple();
    await setup.unsafe(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`).simple();
    for (const f of SEQUENCE) await setup.unsafe(read(f)).simple();
    await setup.unsafe(read('cp26_geo_backfill.sql')).simple();
    await setup`INSERT INTO auth.users (id, email) VALUES (${U}, 'owner@example.test')`;
    await setup`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES (${id(10)}, ${U}, 'Wines', '🍷')`;
    await setup.unsafe(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ('${id(10)}', '${U}', '[{"key":"c_region","label":"Region","type":"text"}]')`);
    for (const n of [20, 21, 22, 23, 24]) await setup`INSERT INTO public.custom_list_items (id, list_id, user_id, name) VALUES (${id(n)}, ${id(10)}, ${U}, ${`Wine ${n}`})`;
    await setup`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES (${id(21)}, ${id(10)}, ${U}, '{}'), (${id(23)}, ${id(10)}, ${U}, '{}')`;
    await new Promise((r) => setTimeout(r, 20));
    await setup`INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by, snapshot_at) VALUES (${RUN}, ${CLASSIFIER_VERSION}, 'race test', 'test', now())`;
    await setup.end();
    a = postgres(URL_!, { max: 1, onnotice: () => undefined, connection: { application_name: 'person' } });
    b = postgres(URL_!, { max: 1, onnotice: () => undefined, connection: { application_name: 'backfill' } });
    watch = postgres(URL_!, { max: 1, onnotice: () => undefined });
  }, 600_000);
  afterAll(async () => { await Promise.all([a?.end({ timeout: 1 }), b?.end({ timeout: 1 }), watch?.end({ timeout: 1 })]); });

  it('the person saves the first details of an item while the backfill fills it: the person’s value wins', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const person = a.begin(async (tx) => {
      await tx`INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values") VALUES (${id(20)}, ${id(10)}, ${U}, '{"c_region":"Bolgheri, Italy"}')`;
      await gate; // not committed yet
    });
    await new Promise((r) => setTimeout(r, 50));
    const backfill = apply(id(20), 'Tuscany, Italy', 'Wine 20');
    expect(await waitingOnLock('backfill')).toBe(true);
    release();
    await person;
    expect(await backfill).toBe('has_value');
    expect(await regionOf(id(20))).toBe('Bolgheri, Italy');
  });

  it('the person edits while the backfill holds the row: both finish, and the person’s value is what stays', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let outcome = '';
    const backfill = b.begin(async (tx) => {
      outcome = (await tx`SELECT afiyeat_geo.apply_change(${RUN}, 'list_item', ${id(21)}, 'c_region', 'Tuscany, Italy', ${md5('Wine 21')}) o`)[0].o;
      await gate;
    });
    await new Promise((r) => setTimeout(r, 50));
    const person = a`UPDATE public.custom_list_item_owner_values SET "values" = "values" || '{"c_region":"Maremma, Italy"}' WHERE item_id = ${id(21)}`.execute();
    expect(await waitingOnLock('person')).toBe(true);
    release();
    await backfill;
    await person;
    expect(outcome).toBe('applied');
    expect(await regionOf(id(21))).toBe('Maremma, Italy');
  });

  it('the person renames an item while the backfill reaches it: skipped as stale', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const person = a.begin(async (tx) => {
      await tx`UPDATE public.custom_list_items SET name = 'Wine 22 (Etna)' WHERE id = ${id(22)}`;
      await gate;
    });
    await new Promise((r) => setTimeout(r, 50));
    const backfill = apply(id(22), 'Tuscany, Italy', 'Wine 22');
    expect(await waitingOnLock('backfill')).toBe(true);
    release();
    await person;
    expect(await backfill).toBe('stale');
    expect(await regionOf(id(22))).toBeNull();
  });

  it('a revert racing the person’s new choice never removes it', async () => {
    expect(await apply(id(23), 'Tuscany, Italy', 'Wine 23')).toBe('applied');
    expect(await apply(id(24), 'Tuscany, Italy', 'Wine 24')).toBe('applied');
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const person = a.begin(async (tx) => {
      // Choosing exactly the same place on purpose: it is now the person's.
      await tx`UPDATE public.custom_list_item_owner_values SET "values" = "values" || '{"c_region":"Tuscany, Italy"}' WHERE item_id = ${id(23)}`;
      await gate;
    });
    await new Promise((r) => setTimeout(r, 50));
    const revert = b`SELECT * FROM afiyeat_geo.revert_run(${RUN})`.execute();
    expect(await waitingOnLock('backfill')).toBe(true);
    release();
    await person;
    const [r] = await revert;
    // Reverted: Wine 24 only. Kept: Wine 23 (chosen again), Wine 21 (changed), Wine 20 was never applied.
    expect({ reverted: r.reverted, kept: r.kept_changed }).toEqual({ reverted: 1, kept: 2 });
    expect(await regionOf(id(23))).toBe('Tuscany, Italy');
    expect(await regionOf(id(24))).toBeNull();
    expect(await regionOf(id(21))).toBe('Maremma, Italy');
  });
});
