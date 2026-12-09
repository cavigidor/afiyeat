// @vitest-environment node
//
// CP8 daily notifications (db/proposals/daily_notifications.sql) on an
// in-process database holding every repository migration - including the real
// claim_device_token, notify_user and social triggers - then the proposal,
// applied twice. Isolated: nothing here reaches a hosted database or APNs.
// net.http_post (what notify_user uses to call send-push) is replaced with a
// recorder, so each "push" handed to send-push can be inspected.
//
// The long simulation (every 15 minutes over 74 days in 13 zones, overlapping
// runs on a real server) is supabase/tests/daily-notifications/run.sh.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { replayMigrations } from './fixtures/replayMigrations';

const SQL = readFileSync(new URL('../db/proposals/daily_notifications.sql', import.meta.url), 'utf8');
const id = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tok = (n: number) => `${'a'.repeat(56)}${String(n).padStart(8, '0')}`;
const NEW = id(1), OLD = id(2), TRAVELER = id(3), NO_TZ = id(4), BAD_TZ = id(5), QUIET = id(6), TWO_PHONES = id(7), SWITCHER = id(8), FRIEND = id(9);
const KINDS = ['good_morning_fun_fact', 'morning_explore', 'evening_explore'];

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  if (uid) await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  else await db.exec(`SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
}
const refused = async (p: Promise<unknown>, re = /permission denied|row-level security|violates/) => {
  let err: unknown = null;
  try { await p; } catch (e) { err = e; }
  expect(err, 'expected refusal').toBeTruthy();
  expect(String((err as Error).message)).toMatch(re);
};
const optIn = (uid: string, kinds = KINDS) => as(uid, () => q(
  `INSERT INTO notification_consents (user_id, push_kind, consent_version) SELECT $1, unnest($2::text[]), '2026-11-18'`, [uid, kinds]));
const claim = (uid: string, n: number) => as(uid, () => q(`SELECT claim_device_token($1, 'ios')`, [tok(n)]));
const run = async (fn: string, at: string) => (await q<{ n: number }>(`SELECT public.${fn}($1::timestamptz) AS n`, [at]))[0].n;
const sent = () => q<{ user_id: string; title: string; body: string; data: Record<string, unknown> }>(
  `SELECT body->>'user_id' AS user_id, body->>'title' AS title, body->>'body' AS body, body->'data' AS data FROM test_push_log ORDER BY n`);

beforeAll(async () => {
  db = await replayMigrations();
  // What notify_user sends to send-push, recorded instead of sent.
  await db.exec(`
    CREATE TABLE public.test_push_log (n bigserial, url text, body jsonb);
    CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 1000)
      RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.test_push_log (url, body) VALUES (url, body) RETURNING n $$;
    INSERT INTO private.secrets (name, value) VALUES ('internal_push_secret', 'test-only') ON CONFLICT (name) DO UPDATE SET value = 'test-only';
  `);
  const zones: [string, string | null][] = [
    [NEW, 'America/Chicago'], [OLD, 'America/Chicago'], [TRAVELER, 'America/Chicago'], [NO_TZ, null], [BAD_TZ, 'CST'],
    [QUIET, 'America/Chicago'], [TWO_PHONES, 'Asia/Kolkata'], [SWITCHER, 'America/Chicago'], [FRIEND, 'Europe/London'],
  ];
  for (const [u, tz] of zones) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
    if ((await q(`SELECT 1 FROM public.profiles WHERE user_id = $1`, [u])).length === 0) {
      await q(`INSERT INTO public.profiles (user_id, username) VALUES ($1, $2)`, [u, `n${u.slice(-3)}`]);
    }
    await q(`UPDATE public.profiles SET timezone = $2 WHERE user_id = $1`, [u, tz]);
  }
  // OLD registered a phone before the consent system existed.
  await claim(OLD, 2);
  await db.exec(SQL);
  await db.exec(SQL); // applying twice must be harmless
}, 180_000);

afterAll(async () => { await db?.close(); });
beforeEach(async () => { await q(`TRUNCATE public.test_push_log`); });

describe('scheduler', () => {
  it('retires the five legacy engagement jobs, keeps maintenance, adds the three daily jobs', async () => {
    const jobs = (await q<{ jobname: string; schedule: string }>(`SELECT DISTINCT jobname, schedule FROM cron.job ORDER BY jobname`));
    const names = jobs.map((j) => j.jobname);
    for (const old of ['good-morning-treat', 'daily-prompt', 'weekly-suggestions', 'weekly-digest', 'inactivity-reminders']) expect(names).not.toContain(old);
    expect(names).toEqual(expect.arrayContaining(['good-morning-fun-fact', 'morning-explore', 'evening-explore', 'purge-expired-place-cache']));
    expect(jobs.filter((j) => j.jobname.endsWith('explore') || j.jobname === 'good-morning-fun-fact').every((j) => j.schedule === '*/15 * * * *')).toBe(true);
  });

  it('only the scheduler (database owner) can run the senders', async () => {
    for (const who of [NEW, null]) {
      await refused(as(who, () => q(`SELECT send_good_morning_fun_fact()`)));
      await refused(as(who, () => q(`SELECT send_local_time_push('good_morning_fun_fact', 7, ARRAY['x'], ARRAY['y'])`)));
      await refused(as(who, () => q(`SELECT notify_user($1, 'x', 'y', '{}')`, [NEW])));
    }
  });
});

describe('consent and defaults', () => {
  it('new and existing accounts get no daily pushes until they opt in; Apple permission alone is not consent', async () => {
    await claim(NEW, 1);
    // 13:00Z = 07:00 Chicago (CST).
    expect(await run('send_good_morning_fun_fact', '2026-12-10 13:00Z')).toBe(0);
    expect(await run('send_morning_explore', '2026-12-10 14:00Z')).toBe(0);
    expect(await run('send_evening_explore', '2026-12-10 23:00Z')).toBe(0);
    expect(await sent()).toEqual([]);
  });

  it('opting in sends each push once at 07:00, 08:00 and 17:00 local, with the Explore deep link', async () => {
    await optIn(NEW);
    expect(await run('send_good_morning_fun_fact', '2026-12-10 13:00Z')).toBe(1);
    expect(await run('send_good_morning_fun_fact', '2026-12-10 13:15Z')).toBe(0); // next 15-minute run: already sent
    expect(await run('send_good_morning_fun_fact', '2026-12-10 14:00Z')).toBe(0); // 08:00 is not the 7am hour
    expect(await run('send_morning_explore', '2026-12-10 14:00Z')).toBe(1);
    expect(await run('send_evening_explore', '2026-12-10 22:45Z')).toBe(0); // 16:45 local
    expect(await run('send_evening_explore', '2026-12-10 23:00Z')).toBe(1);
    const log = await sent();
    expect(log.map((l) => [l.user_id, l.data.type])).toEqual([[NEW, 'good_morning_fun_fact'], [NEW, 'morning_explore'], [NEW, 'evening_explore']]);
    expect(log.every((l) => l.data.route === '/explore')).toBe(true);
    expect(log[0]).toMatchObject({ title: 'Good morning!', data: { collapse_id: 'good_morning_fun_fact:2026-12-10' } });
    const claimed = await q<{ claimed_at: Date }>(`SELECT claimed_at FROM daily_push_sent WHERE user_id = $1 AND push_kind = 'good_morning_fun_fact'`, [NEW]);
    expect(claimed).toHaveLength(1);
  });

  it('each switch is independent, and withdrawing consent stops the push at the next run', async () => {
    await optIn(QUIET, ['evening_explore']);
    await claim(QUIET, 6);
    expect(await run('send_good_morning_fun_fact', '2026-12-11 13:00Z')).toBe(1); // NEW only
    expect((await sent()).map((l) => l.user_id)).toEqual([NEW]);
    await as(NEW, () => q(`DELETE FROM notification_consents WHERE user_id = $1 AND push_kind = 'evening_explore'`, [NEW]));
    expect(await run('send_evening_explore', '2026-12-11 23:00Z')).toBe(1);
    expect((await sent()).map((l) => [l.user_id, l.data.type])).toEqual([[NEW, 'good_morning_fun_fact'], [QUIET, 'evening_explore']]);
  });

  it('the account-wide switch stops daily pushes even with consent; turning it back on resumes them', async () => {
    await as(QUIET, () => q(`INSERT INTO notification_settings (user_id, push_enabled) VALUES ($1, false)`, [QUIET]));
    expect(await run('send_evening_explore', '2026-12-12 23:00Z')).toBe(0);
    await as(QUIET, () => q(`INSERT INTO notification_settings (user_id, push_enabled) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET user_id = excluded.user_id, push_enabled = excluded.push_enabled`, [QUIET]));
    expect(await run('send_evening_explore', '2026-12-13 23:00Z')).toBe(1);
  });
});

describe('time zones', () => {
  it('no saved or a non-IANA time zone gets nothing rather than a guessed hour', async () => {
    for (const [u, n] of [[NO_TZ, 4], [BAD_TZ, 5]] as const) { await optIn(u); await claim(u, n); }
    for (let h = 0; h < 24; h++) {
      const at = `2026-12-14 ${String(h).padStart(2, '0')}:00Z`;
      await run('send_good_morning_fun_fact', at);
      await run('send_morning_explore', at);
      await run('send_evening_explore', at);
    }
    expect((await sent()).filter((l) => l.user_id === NO_TZ || l.user_id === BAD_TZ)).toEqual([]);
  });

  it('follows daylight saving: 07:00 Chicago is 13:00Z in winter and 12:00Z in summer, including change weekends', async () => {
    await optIn(TRAVELER, ['good_morning_fun_fact']);
    await claim(TRAVELER, 3);
    const mine = async (at: string) => { await q(`TRUNCATE test_push_log`); await run('send_good_morning_fun_fact', at); return (await sent()).filter((l) => l.user_id === TRAVELER).length; };
    expect(await mine('2026-03-07 13:00Z')).toBe(1); // Sat, still CST
    expect(await mine('2026-03-08 12:00Z')).toBe(1); // Sun, CDT from 02:00
    expect(await mine('2026-03-09 13:00Z')).toBe(0); // 08:00 CDT - not 7am
    expect(await mine('2026-03-09 12:00Z')).toBe(1);
    expect(await mine('2026-10-31 12:00Z')).toBe(1); // Sat, still CDT
    expect(await mine('2026-11-01 12:00Z')).toBe(0); // Sun, CST from 02:00: 12:00Z is 06:00
    expect(await mine('2026-11-01 13:00Z')).toBe(1);
  });

  it('a time-zone change applies from the next run, still once per local day', async () => {
    await q(`UPDATE profiles SET timezone = 'Europe/Paris' WHERE user_id = $1`, [TRAVELER]);
    await run('send_good_morning_fun_fact', '2026-12-20 06:00Z'); // 07:00 Paris
    await run('send_good_morning_fun_fact', '2026-12-20 13:00Z'); // 07:00 Chicago: the traveler is no longer there
    const mine = (await sent()).filter((l) => l.user_id === TRAVELER);
    expect(mine).toHaveLength(1);
    expect(mine[0].data.collapse_id).toBe('good_morning_fun_fact:2026-12-20');
    // Flying back west the same day can't produce a second one for that date.
    await q(`UPDATE profiles SET timezone = 'America/Chicago' WHERE user_id = $1`, [TRAVELER]);
    await run('send_good_morning_fun_fact', '2026-12-20 13:15Z');
    expect((await sent()).filter((l) => l.user_id === TRAVELER)).toHaveLength(1);
  });

  it('half-hour zones: Asia/Kolkata 07:00 is 01:30Z', async () => {
    await optIn(TWO_PHONES, ['good_morning_fun_fact']);
    await claim(TWO_PHONES, 70);
    await claim(TWO_PHONES, 71);
    expect(await run('send_good_morning_fun_fact', '2026-12-21 01:15Z')).toBe(0); // 06:45
    expect(await run('send_good_morning_fun_fact', '2026-12-21 01:30Z')).toBe(1);
  });
});

describe('devices and accounts', () => {
  it('two phones: one push per account per slot (send-push then fans out to each phone)', async () => {
    expect(await run('send_good_morning_fun_fact', '2026-12-22 01:30Z')).toBe(1);
    expect((await sent()).filter((l) => l.user_id === TWO_PHONES)).toHaveLength(1);
  });

  it('switching accounts on one phone moves the token: the previous account no longer reaches it', async () => {
    await optIn(SWITCHER);
    await claim(SWITCHER, 80);
    await claim(FRIEND, 80); // FRIEND signs in on the same phone
    const owner = await q<{ user_id: string }>(`SELECT user_id FROM device_tokens WHERE token = $1`, [tok(80)]);
    expect(owner).toEqual([{ user_id: FRIEND }]);
    expect(await run('send_good_morning_fun_fact', '2026-12-23 13:00Z')).toBeGreaterThanOrEqual(0);
    expect((await sent()).filter((l) => l.user_id === SWITCHER)).toEqual([]); // no device any more
  });

  it('release_device_token works signed out, only for that token AND account, and ignores junk', async () => {
    await claim(FRIEND, 81);
    const rel = (t: string, u: string | null) => as(null, () => q<{ r: boolean }>(`SELECT release_device_token($1, $2) AS r`, [t, u]));
    expect(await rel(tok(81), SWITCHER)).toEqual([{ r: false }]); // wrong account: nothing removed
    expect(await rel(tok(81), FRIEND)).toEqual([{ r: true }]);
    expect(await rel(tok(81), FRIEND)).toEqual([{ r: false }]);
    expect(await rel('short', FRIEND)).toEqual([{ r: false }]);
    expect(await rel(tok(80), null)).toEqual([{ r: false }]);
    expect((await q(`SELECT 1 FROM device_tokens WHERE token = $1`, [tok(80)])).length).toBe(1); // others untouched
    // Nobody can read tokens they don't own.
    expect(await as(NEW, () => q(`SELECT token FROM device_tokens WHERE token = $1`, [tok(80)]))).toEqual([]);
  });

  it('CP9: a delayed release from the previous account cannot remove the newer registration', async () => {
    await claim(SWITCHER, 82); // SWITCHER signs out offline: release of (82, SWITCHER) is owed
    await claim(FRIEND, 82); // FRIEND then signs in on the same phone and claims it
    expect(await as(null, () => q<{ r: boolean }>(`SELECT release_device_token($1, $2) AS r`, [tok(82), SWITCHER]))).toEqual([{ r: false }]);
    expect(await q(`SELECT user_id FROM device_tokens WHERE token = $1`, [tok(82)])).toEqual([{ user_id: FRIEND }]);
  });

  it('a pre-consent token gets social pushes but no daily ones', async () => {
    expect(await run('send_good_morning_fun_fact', '2026-12-24 13:00Z')).toBeGreaterThanOrEqual(0);
    expect((await sent()).filter((l) => l.user_id === OLD)).toEqual([]);
    await q(`TRUNCATE test_push_log`);
    await q(`INSERT INTO follows (follower_id, following_id, status) VALUES ($1, $2, 'accepted')`, [NEW, OLD]);
    const log = await sent();
    expect(log.filter((l) => l.user_id === OLD).map((l) => l.data.type)).toEqual(['new_follower']);
  });
});

describe('permissions on the new tables', () => {
  it('people see, give and withdraw only their own consent and settings', async () => {
    await refused(as(NEW, () => q(`INSERT INTO notification_consents (user_id, push_kind, consent_version) VALUES ($1, 'morning_explore', 'x')`, [OLD])));
    await refused(as(NEW, () => q(`INSERT INTO notification_consents (user_id, push_kind, consent_version, consented_at) VALUES ($1, 'morning_explore', 'x', '2020-01-01')`, [NEW])));
    await refused(as(NEW, () => q(`INSERT INTO notification_settings (user_id, push_enabled) VALUES ($1, false)`, [OLD])));
    expect(await as(NEW, () => q(`SELECT * FROM notification_settings`))).toEqual([]);
    expect(await as(NEW, () => q(`UPDATE notification_settings SET push_enabled = false WHERE user_id = $1 RETURNING 1`, [QUIET]))).toEqual([]);
    expect((await as(NEW, () => q<{ user_id: string }>(`SELECT user_id FROM notification_consents`))).every((r) => r.user_id === NEW)).toBe(true);
    for (const t of ['notification_consents', 'notification_settings', 'daily_push_sent']) {
      await refused(as(null, () => q(`SELECT * FROM ${t}`)));
    }
    await refused(as(NEW, () => q(`SELECT * FROM daily_push_sent`)));
  });

  it('deleting an account removes its devices, consents, settings and send records', async () => {
    await q(`DELETE FROM auth.users WHERE id = $1`, [QUIET]);
    for (const t of ['device_tokens', 'notification_consents', 'notification_settings', 'daily_push_sent']) {
      expect(await q(`SELECT 1 FROM ${t} WHERE user_id = $1`, [QUIET])).toEqual([]);
    }
  });
});
