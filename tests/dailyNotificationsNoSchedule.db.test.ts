// @vitest-environment node
//
// CP15: db/proposals/daily_notifications_without_schedule.sql - the release step that adds consent
// storage and controls but leaves the daily schedules OFF - plus the targeted test push's
// exactly-one-device rule. Isolated: notify_user's call to send-push is recorded, not sent.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const FULL = readFileSync(new URL('../db/proposals/daily_notifications.sql', import.meta.url), 'utf8');
const SQL = readFileSync(new URL('../db/proposals/daily_notifications_without_schedule.sql', import.meta.url), 'utf8');
const id = (n: number) => `79000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tok = (n: number) => `${'c'.repeat(56)}${String(n).padStart(8, '0')}`;
const TESTER = id(1), OTHER = id(2);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const test = async (uid: string, kind = 'morning_explore') =>
  (await q<{ r: string }>(`SELECT public.send_daily_push_test($1, $2) AS r`, [uid, kind]))[0].r;
const log = () => q<{ user_id: string; data: Record<string, unknown> }>(`SELECT body->>'user_id' AS user_id, body->'data' AS data FROM test_push_log ORDER BY n`);

beforeAll(async () => {
  db = await replayMigrations();
  await db.exec(`
    CREATE TABLE public.test_push_log (n bigserial, url text, body jsonb);
    CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 1000)
      RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.test_push_log (url, body) VALUES (url, body) RETURNING n $$;
    INSERT INTO private.secrets (name, value) VALUES ('internal_push_secret', 'test-only') ON CONFLICT (name) DO UPDATE SET value = 'test-only';`);
  for (const u of [TESTER, OTHER]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM profiles WHERE user_id = $1`, [u])).length === 0) await q(`INSERT INTO profiles (user_id, username) VALUES ($1, $2)`, [u, `t${u.slice(-2)}`]);
    await q(`UPDATE profiles SET timezone = 'America/Chicago' WHERE user_id = $1`, [u]);
  }
  await db.exec(SQL);
  await db.exec(SQL); // safe twice
}, 180_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => { await q(`TRUNCATE test_push_log`); });

describe('without_schedule release step', () => {
  it('is the full proposal minus its scheduler section only', () => {
    expect(FULL.startsWith(SQL.slice(0, SQL.indexOf('-- Scheduler: intentionally NOT included')))).toBe(true);
    expect(SQL).not.toMatch(/cron\.(schedule|unschedule)\(/);
  });

  it('schedules no daily job', async () => {
    const names = (await q<{ jobname: string }>(`SELECT jobname FROM cron.job`)).map((j) => j.jobname);
    for (const daily of ['good-morning-fun-fact', 'morning-explore', 'evening-explore']) expect(names).not.toContain(daily);
  });

  it('consent controls work: people opt in and out of their own pushes only', async () => {
    await as(TESTER, () => q(`INSERT INTO notification_consents (user_id, push_kind, consent_version) VALUES ($1, 'morning_explore', '2026-11-18')`, [TESTER]));
    expect((await q(`SELECT 1 FROM notification_consents WHERE user_id = $1`, [TESTER])).length).toBe(1);
    let err = '';
    try { await as(OTHER, () => q(`INSERT INTO notification_consents (user_id, push_kind, consent_version) VALUES ($1, 'morning_explore', 'x')`, [TESTER])); } catch (e) { err = (e as Error).message; }
    expect(err).toMatch(/row-level security|permission denied|violates/);
  });
});

describe('targeted test push (send_daily_push_test)', () => {
  it('no device: nothing sent', async () => {
    expect(await test(TESTER)).toBe('no_device');
    expect(await log()).toEqual([]);
  });

  it('exactly one device: one labelled test push to that account only', async () => {
    await as(TESTER, () => q(`SELECT claim_device_token($1, 'ios')`, [tok(1)]));
    await as(OTHER, () => q(`SELECT claim_device_token($1, 'ios')`, [tok(2)]));
    await as(OTHER, () => q(`INSERT INTO notification_consents (user_id, push_kind, consent_version) VALUES ($1, 'morning_explore', '2026-11-18')`, [OTHER]));
    expect(await test(TESTER)).toBe('sent');
    const rows = await log();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: TESTER, data: { type: 'morning_explore', collapse_id: 'morning_explore:test' } });
    expect((await q(`SELECT 1 FROM daily_push_sent`)).length).toBe(0);
  });

  it('a second registered phone: refused, nothing sent', async () => {
    await as(TESTER, () => q(`SELECT claim_device_token($1, 'ios')`, [tok(3)]));
    expect(await test(TESTER)).toBe('multiple_devices');
    expect(await log()).toEqual([]);
  });

  it('no consent for that kind, unknown kinds and app users are refused', async () => {
    expect(await test(TESTER, 'evening_explore')).toBe('no_consent');
    expect(await test(TESTER, 'broadcast')).toBe('unknown_kind');
    let err = '';
    try { await as(TESTER, () => q(`SELECT public.send_daily_push_test($1, 'morning_explore')`, [TESTER])); } catch (e) { err = (e as Error).message; }
    expect(err).toMatch(/permission denied/);
    expect(await log()).toEqual([]);
  });
});
