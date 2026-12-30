// @vitest-environment node
//
// CP15 final RC: the complete proposed production sequence (docs/release/cp15/PRODUCTION_CHECKLIST.md,
// steps 3-9c), replayed in checklist order on every repository migration, each step applied twice (a
// re-run must be harmless). Then the resulting database is checked as a whole: row security, grants,
// which functions signed-out and ordinary callers can run, and that an older app's ordinary reads and
// writes still work. Isolated (PGlite in-process): never connects anywhere.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (f: string) => readFileSync(new URL(`../db/proposals/${f}`, import.meta.url), 'utf8');

/** Checklist order. 3c is conditional in production (only if the preflight shows it's needed); it's included here to prove it's safe. */
export const SEQUENCE = [
  'keep_hidden_item_values.sql', // 3a
  'security_hardening_cp9.sql', // 3b
  'security_conditional_restaurants_signed_out.sql', // 3c (conditional)
  'my_restaurants_cuisine.sql', // 4
  'private_feedback.sql', // 5a
  'daily_notifications_without_schedule.sql', // 6a
  'social_sign_in/social_sign_in_account_safety.sql', // 7a
  'social_sign_in/apple_account_events.sql', // 7b
  'social_sign_in/session_liveness.sql', // 7c
  'apple_maps_cache_access.sql', // 8
  'passport_projection_cp10.sql', // 9
  'official_collections.sql', // 9b
  'shared_lists_v2.sql', // 9c (CP15.1)
  'guest_browsing.sql', // 9d (CP17)
  'guest_browsing_rate_limit.sql', // 9d.1 (request limits and pause switch)
];

const U = '7f000000-0000-4000-8000-000000000001';
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false); SELECT set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claims', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const applied: { file: string; first: string | null; second: string | null }[] = [];
let jobsBefore: string[] = [];

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
  jobsBefore = (await q<{ jobname: string }>(`SELECT jobname FROM cron.job ORDER BY 1`)).map((r) => r.jobname);
  for (const file of SEQUENCE) {
    const sql = read(file);
    const first = await err(db.exec(sql));
    const second = await err(db.exec(sql));
    applied.push({ file, first, second });
  }
  await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'old-client@example.test')`, [U]);
  if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [U])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, 'oldclient')`, [U]);
}, 300_000);
afterAll(async () => { await db?.close(); });

describe('the complete sequence', () => {
  it('every step applies in checklist order, and applies again harmlessly', () => {
    expect(applied.map((a) => [a.file, a.first, a.second])).toEqual(SEQUENCE.map((f) => [f, null, null]));
  });

  it('every table in public has row security on', async () => {
    const off = await q<{ t: string }>(`SELECT c.relname t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1`);
    expect(off).toEqual([]);
  });

  it('signed-out callers can\'t read or write the private tables through the API', async () => {
    // API-reachable privileges only. (Supabase's default table grants also include TRUNCATE, REFERENCES
    // and TRIGGER, which PostgREST can't exercise; see the production checklist, section 0.)
    for (const t of ['feedback_submissions', 'official_collections', 'restaurant_owner_values', 'custom_list_item_owner_values', 'place_cache', 'terms_acceptances', 'shared_list_statuses', 'shared_list_types', 'shared_list_item_images']) {
      const exists = (await q(`SELECT to_regclass('public.${t}') r`))[0].r;
      expect(exists, t).toBeTruthy();
      const privs = await q<{ p: string }>(`SELECT privilege_type p FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND table_name = $1 AND grantee IN ('anon', 'PUBLIC') AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')`, [t]);
      expect(privs.map((r) => r.p), t).toEqual([]);
    }
  });

  it('ordinary users can send feedback but never read it (insert-only; admins read through a checked function)', async () => {
    expect(await err(as(U, () => q(`SELECT * FROM feedback_submissions`)))).toMatch(/permission denied/);
    expect(await err(as(U, () => q(`SELECT * FROM feedback_for_week(current_date)`)))).toMatch(/not_authorized|permission|admin/i);
  });

  it('signed-out callers can run no SECURITY DEFINER function added or changed by the proposals, except those meant for them', async () => {
    const rows = await q<{ f: string }>(`
      SELECT p.proname f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')
       ORDER BY 1`);
    // Pre-existing functions the website or signed-out flows rely on stay as they were; the proposals add none.
    const allowedBefore = new Set((await replayAllowList()).map((r) => r.f));
    // Intended: a phone may give up its own push registration while signed out (CP8/CP9; needs the device
    // token AND the account; the worst it can do is stop pushes to that one phone).
    allowedBefore.add('release_device_token');
    expect(rows.map((r) => r.f).filter((f) => !allowedBefore.has(f))).toEqual([]);
  });

  it('CP17: signed out can run only the six guest readers it adds, and they start empty', async () => {
    const rows = await q<{ f: string }>(`
      SELECT n.nspname || '.' || p.proname f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE (n.nspname = 'afiyeat_guest' OR p.proname LIKE 'guest\\_%' OR p.proname LIKE '%guest\\_visibility%')
         AND has_function_privilege('anon', p.oid, 'EXECUTE') ORDER BY 1`);
    expect(rows.map((r) => r.f)).toEqual([
      'afiyeat_guest.collection_impl', 'afiyeat_guest.collection_presets_impl', 'afiyeat_guest.collections_impl', 'afiyeat_guest.list_impl', 'afiyeat_guest.profile_impl', 'afiyeat_guest.search_profiles_impl',
      'afiyeat_guest.take_guest_request', // 9d.1 request-limit gate (schema not exposed by the Data API)
      'public.guest_collection', 'public.guest_collection_presets', 'public.guest_collections', 'public.guest_list', 'public.guest_profile', 'public.guest_search_profiles',
    ]);
    expect(await as(null, () => q(`SELECT * FROM guest_collections()`))).toEqual([]);
    expect(await as(null, () => q(`SELECT * FROM guest_search_profiles('oldclient')`))).toEqual([]);
  });

  it('an older app keeps working: ordinary list reads and writes, and My Restaurants', async () => {
    const list = (await as(U, () => q<{ id: string }>(`INSERT INTO custom_lists (user_id, name, icon) VALUES ($1, 'Old app list', '🎬') RETURNING id`, [U])))[0];
    await as(U, () => q(`INSERT INTO custom_list_items (list_id, user_id, name, status) VALUES ($1, $2, 'Dune', 'todo')`, [list.id, U]));
    await as(U, () => q(`INSERT INTO restaurants (user_id, name, status) VALUES ($1, 'Saffron', 'to_go')`, [U]));
    expect((await as(U, () => q(`SELECT name FROM custom_list_items WHERE list_id = $1`, [list.id]))).length).toBe(1);
    expect((await as(U, () => q(`SELECT name FROM restaurants WHERE user_id = $1`, [U]))).length).toBe(1);
    // Making it private and visible again, as any list can (only official lists are held private).
    await as(U, () => q(`UPDATE custom_lists SET visibility = 'private' WHERE id = $1`, [list.id]));
    await as(U, () => q(`UPDATE custom_lists SET visibility = 'profile' WHERE id = $1`, [list.id]));
  });

  it('an older app keeps working with shared lists: create, add, mark visited (CP15.1)', async () => {
    const B = '7f000000-0000-4000-8000-000000000002';
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'partner@example.test') ON CONFLICT DO NOTHING`, [B]);
    const list = (await as(U, () => q<{ id: string }>(`INSERT INTO shared_lists (name, user_a, user_b) VALUES ('Old app shared', $1, $2) RETURNING id`, [U, B])))[0];
    const item = (await as(B, () => q<{ id: string }>(`INSERT INTO shared_list_items (list_id, added_by, name, status) VALUES ($1, $2, 'Old item', 'to_go') RETURNING id`, [list.id, B])))[0];
    await as(U, () => q(`UPDATE shared_list_items SET status = 'went_to', visited_at = now() WHERE id = $1`, [item.id]));
    const row = (await as(B, () => q<{ status: string; meaning: string }>(`SELECT i.status, s.meaning FROM shared_list_items i JOIN shared_list_statuses s ON s.id = i.status_id WHERE i.id = $1`, [item.id])))[0];
    expect(row).toEqual({ status: 'went_to', meaning: 'done' });
  });

  it('no new schedule is created by this sequence (the daily pushes stay off)', async () => {
    const after = (await q<{ jobname: string }>(`SELECT jobname FROM cron.job ORDER BY 1`)).map((r) => r.jobname);
    expect(after).toEqual(jobsBefore);
    expect(after.filter((j) => /good-morning-fun-fact|morning-explore|evening-explore/.test(j))).toEqual([]);
  });
});

/** Signed-out-executable SECURITY DEFINER functions on the repository migrations alone (before the proposals). */
let cached: { f: string }[] | null = null;
async function replayAllowList() {
  if (cached) return cached;
  const base = await replayMigrations();
  cached = (await base.query<{ f: string }>(`
    SELECT p.proname f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')`)).rows;
  await base.close();
  return cached;
}
