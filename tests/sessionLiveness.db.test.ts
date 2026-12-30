// @vitest-environment node
//
// CP15 fix C: db/proposals/social_sign_in/session_liveness.sql. An access token whose session was
// ended (Apple revocation, sign-out everywhere) can no longer register a device or finish account
// setup, even though the token itself stays valid until it expires.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (f: string) => readFileSync(new URL(`../db/proposals/social_sign_in/${f}`, import.meta.url), 'utf8');
const U = '78000000-0000-4000-8000-000000000001';
const LIVE = '78000000-0000-4000-8000-0000000000a1', GONE = '78000000-0000-4000-8000-0000000000a2';
const VERSIONS = ['2026-10-07', '2026-10-07'];

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
/** As PostgREST does it: role, sub and the full claims (with or without a session id). */
async function as<T>(sessionId: string | null, fn: () => Promise<T>): Promise<T> {
  const claims = JSON.stringify(sessionId ? { sub: U, role: 'authenticated', session_id: sessionId } : { sub: U, role: 'authenticated' });
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U}', false); SELECT set_config('request.jwt.claims', '${claims}', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claims', '', false);`); }
}
const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
const claim = (sid: string | null, token: string) => as(sid, () => q(`SELECT claim_device_token($1, 'ios')`, [token]));
const setup = (sid: string | null, name: string) => as(sid, () => q(`SELECT complete_account_setup($1, '', $2, $3)`, [name, ...VERSIONS]));

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
  await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'u@example.test')`, [U]);
  await q(`INSERT INTO auth.sessions (id, user_id) VALUES ($1, $2)`, [LIVE, U]);
  await db.exec(read('social_sign_in_account_safety.sql'));
  await db.exec(read('session_liveness.sql'));
  await db.exec(read('session_liveness.sql')); // safe twice
}, 180_000);
afterAll(async () => { await db?.close(); });

describe('device registration', () => {
  it('works with a live session', async () => {
    expect(await err(claim(LIVE, 'a'.repeat(64)))).toBeNull();
    expect((await q(`SELECT 1 FROM device_tokens WHERE user_id = $1`, [U])).length).toBe(1);
  });

  it('is refused once the session has been ended, though the token is still otherwise valid', async () => {
    expect(await err(claim(GONE, 'b'.repeat(64)))).toMatch(/session_ended/);
    expect(await q(`SELECT 1 FROM device_tokens WHERE token = $1`, ['b'.repeat(64)])).toEqual([]);
  });

  it('is refused for a session past its not_after', async () => {
    await q(`UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE id = $1`, [LIVE]);
    expect(await err(claim(LIVE, 'c'.repeat(64)))).toMatch(/session_ended/);
    await q(`UPDATE auth.sessions SET not_after = NULL WHERE id = $1`, [LIVE]);
  });

  it('tokens without a session id (older tokens, service calls) behave as before', async () => {
    expect(await err(claim(null, 'd'.repeat(64)))).toBeNull();
  });
});

describe('account setup (Terms acceptance)', () => {
  it('is refused for an ended session and recorded for a live one', async () => {
    expect(await err(setup(GONE, 'ada_l'))).toMatch(/session_ended/);
    expect(await q(`SELECT 1 FROM terms_acceptances WHERE user_id = $1`, [U])).toEqual([]);
    expect(await err(setup(LIVE, 'ada_l'))).toBeNull();
    expect((await q(`SELECT 1 FROM terms_acceptances WHERE user_id = $1`, [U])).length).toBe(1);
  });

  it('the original function is no longer callable directly by the app', async () => {
    expect(await err(as(LIVE, () => q(`SELECT complete_account_setup_unchecked('x_y', '', $1, $2)`, VERSIONS)))).toMatch(/permission denied/);
  });

  it('rolls back cleanly', async () => {
    await db.exec(read('session_liveness_rollback.sql'));
    expect(await err(claim(GONE, 'e'.repeat(64)))).toBeNull(); // old behaviour
    expect((await q(`SELECT count(*)::int n FROM pg_proc WHERE proname = 'complete_account_setup_unchecked'`))[0]).toEqual({ n: 0 });
    expect(await err(setup(LIVE, 'ada_m'))).toBeNull();
  });
});
