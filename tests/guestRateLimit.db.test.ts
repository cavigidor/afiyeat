// @vitest-environment node
//
// 9d.1 guest browsing request limits (db/proposals/guest_browsing_rate_limit.sql), applied after the
// complete release sequence on an isolated in-process copy of every repository migration (PGlite).
// Signed-out calls are counted per client address and across all clients and refused with PT429
// (HTTP 429) above the limit; signed-in calls are not counted; the operator switch pauses every
// guest function with PT503; the hard switch removes signed-out access; the rollback restores 9d.
// The HTTP mapping (429/503 through PostgREST) is exercised separately on a local Supabase stack.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';
import { SEQUENCE } from './releaseSequence.db.test';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');
const LIMIT = read('guest_browsing_rate_limit.sql');
const LIMIT_ROLLBACK = read('guest_browsing_rate_limit_rollback.sql');
const OFF = read('guest_browsing_signed_out_off.sql');
const ON = read('guest_browsing_signed_out_on.sql');
const U = '7c000000-0000-4000-8000-000000000001';

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e as Error & { code?: string }; } };

/** One request as PostgREST would run it: role, JWT claims and request headers for this transaction. */
async function request<T>(who: 'anon' | string, headers: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const claims = who === 'anon' ? { role: 'anon' } : { role: 'authenticated', sub: who };
  await db.exec('BEGIN');
  try {
    await db.exec(`SET LOCAL ROLE ${who === 'anon' ? 'anon' : 'authenticated'}`);
    await db.query(`SELECT set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true), set_config('request.jwt.claim.sub', $3, true)`,
      [JSON.stringify(claims), JSON.stringify(headers), who === 'anon' ? '' : who]);
    const out = await fn();
    await db.exec('COMMIT');
    return out;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}
const presets = (who: 'anon' | string, headers: Record<string, string>) =>
  request(who, headers, () => q(`SELECT * FROM public.guest_collection_presets()`));
const setLimits = (perClient: number, all: number) =>
  q(`UPDATE afiyeat_guest.request_limits SET per_client_per_minute = $1, all_clients_per_minute = $2, enabled = true`, [perClient, all]);
const reset = () => q(`DELETE FROM afiyeat_guest.request_counts`);

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
  for (const f of SEQUENCE) await db.exec(read(f));
  await db.exec(LIMIT);
  await db.exec(LIMIT); // a re-run must be harmless
  await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'member@example.test')`, [U]);
}, 300_000);
afterAll(async () => { await db?.close(); });

describe('9d.1 guest request limits', () => {
  it('installs one settings row with the documented defaults, private to the database', async () => {
    expect(await q(`SELECT enabled, per_client_per_minute, all_clients_per_minute FROM afiyeat_guest.request_limits`))
      .toEqual([{ enabled: true, per_client_per_minute: 120, all_clients_per_minute: 3000 }]);
    for (const role of ['anon', 'authenticated']) {
      expect(await q(`SELECT has_table_privilege($1, 'afiyeat_guest.request_limits', 'SELECT') s, has_table_privilege($1, 'afiyeat_guest.request_counts', 'SELECT') c`, [role]))
        .toEqual([{ s: false, c: false }]);
    }
  });

  it('keeps every entry point\'s signature and grants, and makes them VOLATILE so the counter can be written', async () => {
    const rows = await q<{ f: string; vol: string; anon: boolean; auth: boolean }>(`
      SELECT p.oid::regprocedure::text f, p.provolatile vol, has_function_privilege('anon', p.oid, 'EXECUTE') anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') auth
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'guest\\_%' ORDER BY 1`);
    expect(rows.map((r) => r.f)).toEqual([
      'guest_collection(uuid,integer,integer)', 'guest_collection_presets()', 'guest_collections(text,integer,integer)',
      'guest_list(uuid,uuid,integer,integer)', 'guest_profile(uuid,integer,integer)', 'guest_search_profiles(text,integer,integer)',
    ]);
    expect(rows.every((r) => r.vol === 'v' && r.anon && r.auth)).toBe(true);
  });

  it('serves signed-out callers up to the per-client limit, then refuses with PT429 without reading', async () => {
    await reset(); await setLimits(5, 1000);
    const ip = { 'cf-connecting-ip': '203.0.113.7' };
    for (let i = 0; i < 5; i++) expect(Array.isArray(await presets('anon', ip))).toBe(true);
    const e = await err(presets('anon', ip));
    expect(e?.code).toBe('PT429');
    // The refused request rolled its own increment back.
    expect(await q(`SELECT hits FROM afiyeat_guest.request_counts WHERE client_key <> 'all'`)).toEqual([{ hits: 5 }]);
    // Another client is unaffected.
    expect(Array.isArray(await presets('anon', { 'cf-connecting-ip': '198.51.100.9' }))).toBe(true);
  });

  it('prefers cf-connecting-ip over X-Forwarded-For and stores only a hash and the header used', async () => {
    await reset(); await setLimits(2, 1000);
    const spoof = (n: number) => ({ 'cf-connecting-ip': '203.0.113.50', 'x-forwarded-for': `10.0.0.${n}, 203.0.113.50` });
    await presets('anon', spoof(1)); await presets('anon', spoof(2));
    expect((await err(presets('anon', spoof(3))))?.code).toBe('PT429');
    const keys = await q<{ client_key: string; key_source: string }>(`SELECT client_key, key_source FROM afiyeat_guest.request_counts WHERE client_key <> 'all'`);
    expect(keys).toHaveLength(1);
    expect(keys[0].key_source).toBe('cf-connecting-ip');
    expect(keys[0].client_key).toMatch(/^[0-9a-f]{32}$/);
    expect(keys[0].client_key).not.toContain('203.0.113.50');
  });

  it('falls back to the first X-Forwarded-For entry; the all-clients limit bounds rotating addresses', async () => {
    await reset(); await setLimits(100, 3);
    for (let n = 1; n <= 3; n++) await presets('anon', { 'x-forwarded-for': `192.0.2.${n}` });
    expect((await err(presets('anon', { 'x-forwarded-for': '192.0.2.99' })))?.code).toBe('PT429');
    expect(await q(`SELECT DISTINCT key_source FROM afiyeat_guest.request_counts WHERE client_key <> 'all'`)).toEqual([{ key_source: 'x-forwarded-for' }]);
  });

  it('does not count signed-in callers or direct database sessions', async () => {
    await reset(); await setLimits(1, 1);
    for (let i = 0; i < 4; i++) expect(Array.isArray(await presets(U, { 'cf-connecting-ip': '203.0.113.7' }))).toBe(true);
    for (let i = 0; i < 3; i++) expect(Array.isArray(await q(`SELECT * FROM public.guest_collection_presets()`))).toBe(true);
    expect(await q(`SELECT count(*)::int n FROM afiyeat_guest.request_counts`)).toEqual([{ n: 0 }]);
  });

  it('every one of the six entry points goes through the gate', async () => {
    await reset(); await setLimits(1, 1000);
    const calls = [
      `SELECT * FROM public.guest_collections(NULL, 5, 0)`,
      `SELECT public.guest_collection('${U}', 5, 0)`,
      `SELECT * FROM public.guest_search_profiles('abc', 5, 0)`,
      `SELECT public.guest_profile('${U}', 5, 0)`,
      `SELECT public.guest_list('${U}', '${U}', 5, 0)`,
      `SELECT * FROM public.guest_collection_presets()`,
    ];
    for (const [i, sql] of calls.entries()) {
      const ip = { 'cf-connecting-ip': `203.0.113.${100 + i}` };
      expect(await err(request('anon', ip, () => q(sql)))).toBeNull();
      expect((await err(request('anon', ip, () => q(sql))))?.code).toBe('PT429');
    }
  });

  it('the operator switch pauses all six for everyone with PT503, and resumes', async () => {
    await reset(); await setLimits(120, 3000);
    await q(`UPDATE afiyeat_guest.request_limits SET enabled = false, updated_at = now()`);
    expect((await err(presets('anon', { 'cf-connecting-ip': '203.0.113.7' })))?.code).toBe('PT503');
    expect((await err(presets(U, {})))?.code).toBe('PT503');
    expect((await err(request(U, {}, () => q(`SELECT public.my_guest_visibility() v`))))).toBeNull(); // owner settings unaffected
    await q(`UPDATE afiyeat_guest.request_limits SET enabled = true, updated_at = now()`);
    expect(Array.isArray(await presets('anon', { 'cf-connecting-ip': '203.0.113.7' }))).toBe(true);
  });

  it('the hard switch removes signed-out access only, and is reversible', async () => {
    await db.exec(OFF); await db.exec(OFF);
    expect(String((await err(presets('anon', { 'cf-connecting-ip': '203.0.113.8' })))?.message)).toMatch(/permission denied/);
    expect(Array.isArray(await presets(U, {}))).toBe(true);
    await db.exec(ON); await db.exec(ON);
    expect(Array.isArray(await presets('anon', { 'cf-connecting-ip': '203.0.113.8' }))).toBe(true);
  });

  it('the rollback restores 9d exactly and removes the gate and its tables', async () => {
    await db.exec(LIMIT_ROLLBACK); await db.exec(LIMIT_ROLLBACK);
    const rows = await q<{ vol: string; lang: string; anon: boolean }>(`
      SELECT p.provolatile vol, l.lanname lang, has_function_privilege('anon', p.oid, 'EXECUTE') anon
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'guest\\_%'`);
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.vol === 's' && r.lang === 'sql' && r.anon)).toBe(true);
    expect(await q(`SELECT to_regclass('afiyeat_guest.request_limits') a, to_regclass('afiyeat_guest.request_counts') b, to_regprocedure('afiyeat_guest.take_guest_request()') c`))
      .toEqual([{ a: null, b: null, c: null }]);
    expect(Array.isArray(await presets('anon', { 'cf-connecting-ip': '203.0.113.7' }))).toBe(true);
    await db.exec(LIMIT); // and it can be applied again afterwards
    expect(await q(`SELECT enabled FROM afiyeat_guest.request_limits`)).toEqual([{ enabled: true }]);
  });
});
