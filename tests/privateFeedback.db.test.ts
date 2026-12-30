// @vitest-environment node
//
// Shape Afiyeat feedback (db/proposals/private_feedback.sql) on an in-process database that holds every
// migration in the repository, then the proposal. Isolated: nothing here touches a hosted database.
//
// People: ANA and BO (ordinary signed-in users), ADMIN (role granted the only way it can be - directly
// in user_roles by the database owner), MOD (a moderator, who is not an admin), and signed-out visitors.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const SQL = readFileSync(new URL('../db/proposals/private_feedback.sql', import.meta.url), 'utf8');
const ROLLBACK = readFileSync(new URL('../db/proposals/private_feedback_rollback.sql', import.meta.url), 'utf8');

const id = (n: number) => `71000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ANA = id(1), BO = id(2), ADMIN = id(3), MOD = id(4);
let seq = 100;
const req = () => id(seq++);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false); SELECT set_config('request.jwt.claim.role', 'authenticated', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claim.role', 'anon', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claim.role', '', false);`); }
}
const errorOf = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return `${(e as Error).message} ${(e as { code?: string }).code ?? ''}`; }
  return null;
};
const refused = async (p: Promise<unknown>, pattern?: RegExp) => {
  const err = await errorOf(p);
  expect(err, 'expected the statement to be refused').toBeTruthy();
  if (pattern) expect(err).toMatch(pattern);
};
const send = (who: string | null, category: string, message: string, request = req(), extra: Record<string, string> = {}) =>
  as(who, () => q(
    `INSERT INTO feedback_submissions (category, message, app_version, platform, client_request_id) VALUES ($1, $2, $3, $4, $5)`,
    [category, message, extra.app_version ?? '1.0.0', extra.platform ?? 'ios', request]));
const rowsOf = (uid: string) => q<{ message: string; category: string }>(`SELECT * FROM feedback_submissions WHERE submitter_id = $1 ORDER BY created_at`, [uid]);
/** Seed a row as if it had been sent at `at` (owner only; the trigger always stamps "now" otherwise). */
const backdated = async (uid: string, category: string, message: string, at: string) => {
  await db.exec(`ALTER TABLE feedback_submissions DISABLE TRIGGER feedback_submissions_before_insert`);
  try {
    await q(`INSERT INTO feedback_submissions (submitter_id, category, message, client_request_id, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [uid, category, message, req(), at]);
  } finally {
    await db.exec(`ALTER TABLE feedback_submissions ENABLE TRIGGER feedback_submissions_before_insert`);
  }
};

beforeAll(async () => {
  db = await replayMigrations();
  for (const u of [ANA, BO, ADMIN, MOD]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
  }
  await db.exec(SQL);
  await q(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin'), ($2, 'moderator')`, [ADMIN, MOD]);
}, 120_000);

afterAll(async () => { await db?.close(); });

describe('sending feedback', () => {
  it('a signed-in person can send each category; the server records who and when', async () => {
    await send(ANA, 'feature', '  Please add a video games list  ');
    await send(ANA, 'list_type', 'Board games');
    await send(ANA, 'bug', 'The map froze when I zoomed out');
    const rows = await rowsOf(ANA) as unknown as { message: string; category: string; submitter_id: string; created_at: Date; platform: string; app_version: string }[];
    expect(rows.map((r) => r.category)).toEqual(['feature', 'list_type', 'bug']);
    expect(rows[0].message).toBe('Please add a video games list');
    expect(rows.every((r) => r.submitter_id === ANA && r.platform === 'ios' && r.app_version === '1.0.0')).toBe(true);
  });

  it('signed-out visitors cannot send feedback', async () => {
    await refused(send(null, 'feature', 'From nowhere'), /permission denied/);
  });

  it('nobody can send feedback as someone else or pick the time', async () => {
    await refused(as(BO, () => q(`INSERT INTO feedback_submissions (submitter_id, category, message, client_request_id) VALUES ($1, 'feature', 'Impostor', $2)`, [ANA, req()])), /permission denied/);
    await refused(as(BO, () => q(`INSERT INTO feedback_submissions (category, message, client_request_id, created_at) VALUES ('feature', 'Time travel', $1, '2020-01-01')`, [req()])), /permission denied/);
  });

  it('the server validates category, length, version and platform', async () => {
    await refused(send(BO, 'praise', 'Love it'), /check constraint|violates/);
    await refused(send(BO, 'feature', '   '), /check constraint|violates/);
    await refused(send(BO, 'feature', 'ok'), /check constraint|violates/);
    await refused(send(BO, 'feature', 'x'.repeat(2001)), /check constraint|violates/);
    await refused(send(BO, 'feature', 'Valid message', req(), { platform: 'windows' }), /check constraint|violates/);
    await refused(send(BO, 'feature', 'Valid message', req(), { app_version: '1.0; DROP TABLE' }), /check constraint|violates/);
    await send(BO, 'feature', 'y'.repeat(2000));
    expect((await rowsOf(BO)).length).toBe(1);
  });

  it('a double tap (same request id) and the same message twice are stored once', async () => {
    const r = req();
    await send(BO, 'bug', 'Photos did not upload', r);
    await refused(send(BO, 'bug', 'Photos did not upload', r), /already received|23505/);
    await refused(send(BO, 'bug', 'photos did not upload  '), /already received|23505/);
    expect((await rowsOf(BO)).filter((x) => x.message === 'Photos did not upload').length).toBe(1);
  });

  it('limits how much one account can send in an hour, without affecting others', async () => {
    const before = (await rowsOf(BO)).length;
    let sent = before;
    while (sent < 10) { await send(BO, 'feature', `Idea number ${sent}`); sent++; }
    await refused(send(BO, 'feature', 'One idea too many'), /try again later/);
    await send(ANA, 'feature', 'Ana is not limited by Bo');
  });
});

describe('who can read feedback', () => {
  it('ordinary people cannot read, change or delete any feedback - their own included', async () => {
    for (const who of [ANA, BO, MOD]) {
      await refused(as(who, () => q(`SELECT * FROM feedback_submissions`)), /permission denied/);
      await refused(as(who, () => q(`UPDATE feedback_submissions SET message = 'edited'`)), /permission denied/);
      await refused(as(who, () => q(`DELETE FROM feedback_submissions`)), /permission denied/);
    }
    await refused(as(null, () => q(`SELECT * FROM feedback_submissions`)), /permission denied/);
  });

  it('only admins can retrieve feedback; moderators and ordinary users are refused', async () => {
    const range = [`${new Date(Date.now() - 86400e3).toISOString()}`, `${new Date(Date.now() + 86400e3).toISOString()}`];
    for (const who of [ANA, BO, MOD]) {
      await refused(as(who, () => q(`SELECT * FROM feedback_for_period($1, $2)`, range)), /Only admins/);
      await refused(as(who, () => q(`SELECT * FROM feedback_for_week(current_date)`)), /Only admins/);
    }
    await refused(as(null, () => q(`SELECT * FROM feedback_for_period($1, $2)`, range)), /permission denied/);
    const rows = await as(ADMIN, () => q<{ submitter_key: string; message: string }>(`SELECT * FROM feedback_for_period($1, $2)`, range));
    expect(rows.length).toBeGreaterThan(10);
  });

  it('admin results never include account ids, and the submitter key counts people within one report only', async () => {
    const range = [new Date(Date.now() - 86400e3).toISOString(), new Date(Date.now() + 86400e3).toISOString()];
    const rows = await as(ADMIN, () => q<Record<string, unknown>>(`SELECT * FROM feedback_for_period($1, $2)`, range));
    expect(Object.keys(rows[0]).sort()).toEqual(['app_version', 'category', 'created_at', 'id', 'message', 'platform', 'submitter_key']);
    const text = JSON.stringify(rows);
    for (const u of [ANA, BO]) expect(text).not.toContain(u);
    expect(new Set(rows.map((r) => r.submitter_key)).size).toBe(2);
    const other = await as(ADMIN, () => q<{ submitter_key: string }>(`SELECT * FROM feedback_for_period($1, $2)`,
      [new Date(Date.now() - 2 * 86400e3).toISOString(), range[1]]));
    const keysA = new Set(rows.map((r) => r.submitter_key));
    expect(other.some((r) => keysA.has(r.submitter_key))).toBe(false);
  });

  it('refuses unbounded or backwards ranges', async () => {
    await refused(as(ADMIN, () => q(`SELECT * FROM feedback_for_period('2026-01-01', '2026-03-01')`)), /at most 32 days/);
    await refused(as(ADMIN, () => q(`SELECT * FROM feedback_for_period('2026-02-01', '2026-01-01')`)), /at most 32 days/);
  });

  it('an admin role cannot be self-granted', async () => {
    await refused(as(BO, () => q(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')`, [BO])), /permission denied|row-level security/);
  });
});

describe('the reporting week (Monday-Sunday, America/Chicago)', () => {
  it('starts Monday 00:00 Chicago time, in winter and summer', async () => {
    const winter = await q<{ week_start: Date; week_end: Date }>(`SELECT * FROM feedback_week_bounds('2026-12-09')`);
    expect(winter[0].week_start.toISOString()).toBe('2026-12-07T06:00:00.000Z');
    expect(winter[0].week_end.toISOString()).toBe('2026-12-14T06:00:00.000Z');
    const summer = await q<{ week_start: Date; week_end: Date }>(`SELECT * FROM feedback_week_bounds('2026-07-05')`);
    expect(summer[0].week_start.toISOString()).toBe('2026-06-29T05:00:00.000Z');
    // The week daylight saving ends (Sunday 2026-11-01) is 7 days and 1 hour long.
    const fallBack = await q<{ week_start: Date; week_end: Date }>(`SELECT * FROM feedback_week_bounds('2026-10-28')`);
    expect(fallBack[0].week_start.toISOString()).toBe('2026-10-26T05:00:00.000Z');
    expect(fallBack[0].week_end.toISOString()).toBe('2026-11-02T06:00:00.000Z');
  });

  it('includes Sunday 23:59 Chicago and excludes the next Monday 00:00', async () => {
    await backdated(ANA, 'feature', 'Sunday night idea', '2026-11-30T05:59:00Z'); // Sun 29 Nov 23:59 CST
    await backdated(ANA, 'feature', 'Monday morning idea', '2026-11-30T06:00:00Z'); // Mon 30 Nov 00:00 CST
    await backdated(BO, 'feature', 'Monday early idea', '2026-11-23T06:00:00Z'); // Mon 23 Nov 00:00 CST
    const week = await as(ADMIN, () => q<{ message: string }>(`SELECT * FROM feedback_for_week('2026-11-25')`));
    expect(week.map((r) => r.message)).toEqual(['Monday early idea', 'Sunday night idea']);
    const next = await as(ADMIN, () => q<{ message: string }>(`SELECT * FROM feedback_for_week('2026-11-30')`));
    expect(next.map((r) => r.message)).toEqual(['Monday morning idea']);
  });
});

describe('account deletion and removal', () => {
  it('deleting an account deletes that person\'s feedback and nobody else\'s', async () => {
    const boBefore = (await rowsOf(BO)).length;
    expect(boBefore).toBeGreaterThan(0);
    const anaBefore = (await rowsOf(ANA)).length;
    await q(`DELETE FROM auth.users WHERE id = $1`, [BO]);
    expect((await rowsOf(BO)).length).toBe(0);
    expect((await rowsOf(ANA)).length).toBe(anaBefore);
  });

  it('the rollback removes everything it added', async () => {
    await db.exec(ROLLBACK);
    const left = await q(`SELECT proname FROM pg_proc WHERE proname LIKE 'feedback%'`);
    expect(left).toEqual([]);
    expect(await q(`SELECT to_regclass('public.feedback_submissions') AS t`)).toEqual([{ t: null }]);
    // And the proposal applies cleanly again afterwards.
    await db.exec(SQL);
  });
});
