// send-push consent enforcement and delivery with a fake database and a fake
// APNs. No network, no real tokens, nothing sent.
import { describe, expect, it, vi } from 'vitest';
import { deliver, loadRecipients, type Target } from '../supabase/functions/send-push/deliver';
import { apnsRequest, recipientTag, redactToken, requiredConsent, routeForPush, DAILY_PUSH_TTL_SECONDS } from '../supabase/functions/send-push/policy';
import { routeForPush as appRoute } from '@/lib/pushRoutes';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

type Tables = Record<string, Record<string, unknown>[]>;
/** Enough of supabase-js's query builder for loadRecipients: select / eq / in. */
function fakeDb(tables: Tables, missing: string[] = []) {
  return {
    from(table: string) {
      const filters: ((r: Record<string, unknown>) => boolean)[] = [];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
        in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return q; },
        then: (resolve: (v: unknown) => void) => {
          if (missing.includes(table)) return resolve({ data: null, error: { code: 'PGRST205', message: 'missing' } });
          return resolve({ data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null });
        },
      };
      return q;
    },
  };
}

const tables = (): Tables => ({
  device_tokens: [
    { id: 't1', user_id: A, token: 'tokA1'.padEnd(64, '0') },
    { id: 't2', user_id: A, token: 'tokA2'.padEnd(64, '0') },
    { id: 't3', user_id: B, token: 'tokB1'.padEnd(64, '0') },
    { id: 't4', user_id: C, token: 'tokC1'.padEnd(64, '0') },
  ],
  notification_consents: [
    { user_id: A, push_kind: 'good_morning_fun_fact' },
    { user_id: B, push_kind: 'good_morning_fun_fact' },
    { user_id: B, push_kind: 'evening_explore' },
  ],
  notification_settings: [{ user_id: B, push_enabled: false }],
});

async function sendTo(target: Target, input: { title: string; body: string; data?: Record<string, unknown> }, caller: 'internal' | 'admin' | 'self' = 'internal', consentKind?: string, t = tables(), missing: string[] = []) {
  const consent = requiredConsent(caller, input.data, consentKind);
  if (consent === 'invalid') return { refused: true as const };
  const loaded = await loadRecipients(fakeDb(t, missing), target, consent);
  if ('error' in loaded) return { error: loaded.error };
  const apns = vi.fn(async () => ({ ok: true, status: 200 }));
  const result = await deliver(loaded, consent, input, apns, () => undefined, 1_000_000);
  return { result, apns, tokens: apns.mock.calls.map((c) => (c as unknown[])[0] as string), requests: apns.mock.calls.map((c) => (c as unknown[])[1]) };
}

describe('consent and the account-wide switch, enforced in send-push', () => {
  it('a daily push goes only to devices of consenting accounts with push on, once per device', async () => {
    const r = await sendTo({ mode: 'single', userIds: [A] }, { title: 'Good morning!', body: 'fact', data: { type: 'good_morning_fun_fact', route: '/explore', collapse_id: 'good_morning_fun_fact:2026-12-10' } });
    expect(r.tokens).toHaveLength(2);
    const none = await sendTo({ mode: 'single', userIds: [C] }, { title: 'x', body: 'y', data: { type: 'good_morning_fun_fact' } });
    expect(none.result?.sent).toBe(0); // C never consented
    const off = await sendTo({ mode: 'single', userIds: [B] }, { title: 'x', body: 'y', data: { type: 'good_morning_fun_fact' } });
    expect(off.result).toMatchObject({ sent: 0, skipped: 1 }); // B consented but turned push off
  });

  it('social pushes need no consent but respect the account-wide switch', async () => {
    const a = await sendTo({ mode: 'single', userIds: [C] }, { title: 'New follower', body: 'x', data: { type: 'new_follower', follower_id: A } });
    expect(a.result?.sent).toBe(1);
    const b = await sendTo({ mode: 'single', userIds: [B] }, { title: 'New follower', body: 'x', data: { type: 'new_follower', follower_id: A } });
    expect(b.result?.sent).toBe(0);
  });

  it('manual admin sends must name a consent and reach only accounts that gave it', async () => {
    expect(await sendTo({ mode: 'broadcast', userIds: [] }, { title: 'Hi', body: 'all' }, 'admin')).toEqual({ refused: true });
    expect(await sendTo({ mode: 'multi', userIds: [A, B, C] }, { title: 'Hi', body: 'x', data: { type: 'new_follower' } }, 'admin')).toEqual({ refused: true });
    const r = await sendTo({ mode: 'broadcast', userIds: [] }, { title: 'Hi', body: 'evening' }, 'admin', 'evening_explore');
    expect(r.result?.sent).toBe(0); // only B consented to evening, and B has push off
    const m = await sendTo({ mode: 'multi', userIds: [A, B, C] }, { title: 'Hi', body: 'x' }, 'admin', 'good_morning_fun_fact');
    expect(m.tokens.map((t) => t.slice(0, 5))).toEqual(['tokA1', 'tokA2']);
  });

  it('fails closed for daily and manual pushes when the consent table is missing, open for social', async () => {
    const daily = await sendTo({ mode: 'single', userIds: [A] }, { title: 'x', body: 'y', data: { type: 'morning_explore' } }, 'internal', undefined, tables(), ['notification_consents', 'notification_settings']);
    expect(daily).toHaveProperty('error');
    const social = await sendTo({ mode: 'single', userIds: [A] }, { title: 'x', body: 'y', data: { type: 'follow_request' } }, 'internal', undefined, tables(), ['notification_consents', 'notification_settings']);
    expect(social.result?.sent).toBe(2);
  });

  it('the same device token appearing twice is sent once', async () => {
    const t = tables();
    t.device_tokens.push({ id: 't9', user_id: A, token: 'tokA1'.padEnd(64, '0') });
    const r = await sendTo({ mode: 'single', userIds: [A] }, { title: 'x', body: 'y', data: { type: 'new_follower' } }, 'internal', undefined, t);
    expect(r.tokens).toHaveLength(2);
  });
});

describe('what each push carries', () => {
  it('daily pushes: Explore route, recipient tag, collapse id, low priority and a 3-hour expiry', async () => {
    const r = await sendTo({ mode: 'single', userIds: [A] }, { title: 'Good morning!', body: 'fact', data: { type: 'good_morning_fun_fact', route: '/home', collapse_id: 'good_morning_fun_fact:2026-12-10' } });
    const req = r.requests[0] as ReturnType<typeof apnsRequest>;
    expect(req.headers).toMatchObject({ 'apns-collapse-id': 'good_morning_fun_fact:2026-12-10', 'apns-priority': '5', 'apns-expiration': String(1_000_000 + DAILY_PUSH_TTL_SECONDS) });
    expect(req.body).toMatchObject({ route: '/explore', rcpt: await recipientTag(A), aps: { alert: { title: 'Good morning!' } } });
    expect(req.body).not.toHaveProperty('collapse_id');
  });

  it('social pushes open the right screen; unknown or malformed ones open Explore', () => {
    expect(routeForPush({ type: 'new_follower', follower_id: A })).toBe(`/u/${A}`);
    expect(routeForPush({ type: 'follow_request', follower_id: A })).toBe('/activity');
    expect(routeForPush({ type: 'follow_accepted', following_id: B })).toBe(`/u/${B}`);
    expect(routeForPush({ type: 'shared_list_activity', list_id: C })).toBe(`/my-lists/shared/${C}`);
    expect(routeForPush({ type: 'friend_visited_your_to_go' })).toBe('/my-list');
    expect(routeForPush({ type: 'new_follower', follower_id: '../../etc' })).toBe('/activity');
    expect(routeForPush({ type: 'weekly_digest' })).toBe('/explore');
    expect(routeForPush({ route: 'https://evil.example' })).toBe('/explore');
    expect(routeForPush(undefined)).toBe('/explore');
    expect(appRoute).toBe(routeForPush); // the app uses the very same function
  });

  it('recipient tags differ per account and never contain the id', async () => {
    const [a, b] = [await recipientTag(A), await recipientTag(B)];
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{24}$/);
    expect(a).not.toContain(A.slice(0, 8));
  });

  it('logs never contain a whole device token; gone devices are returned for removal', async () => {
    const logs: string[] = [];
    const loaded = await loadRecipients(fakeDb(tables()), { mode: 'single', userIds: [A] }, null);
    if ('error' in loaded) throw new Error('unexpected');
    const result = await deliver(loaded, null, { title: 'x', body: 'y', data: { type: 'new_follower' } },
      async (token) => (token.startsWith('tokA1') ? { ok: false, status: 410, reason: 'Unregistered' } : { ok: false, status: 500, reason: 'InternalServerError' }),
      (...args) => logs.push(args.join(' ')));
    expect(result).toMatchObject({ sent: 0, staleIds: ['t1'] });
    expect(logs.join('\n')).not.toContain('tokA1'.padEnd(64, '0'));
    expect(redactToken('abcdefghijkl')).toBe('abcdef…');
  });
});

describe('CP9: every caller classified; legacy and unknown engagement types cannot bypass consent', () => {
  it('internal (notify_user) callers: social types pass, daily kinds need consent, everything else is refused', async () => {
    const { SOCIAL_PUSH_TYPES, LEGACY_ENGAGEMENT_TYPES } = await import('../supabase/functions/send-push/policy');
    for (const t of SOCIAL_PUSH_TYPES) expect(requiredConsent('internal', { type: t })).toBeNull();
    for (const t of LEGACY_ENGAGEMENT_TYPES) expect(requiredConsent('internal', { type: t })).toBe('invalid');
    for (const t of [undefined, '', 'brand_new_campaign', 'NEW_FOLLOWER']) expect(requiredConsent('internal', { type: t })).toBe('invalid');
    expect(requiredConsent('internal', undefined)).toBe('invalid');
    expect(requiredConsent('internal', { type: 'evening_explore' })).toBe('evening_explore');
  });

  it('a legacy job still scheduled in production sends nothing', async () => {
    for (const type of ['good_morning_treat', 'daily_prompt', 'weekly_digest', 'inactivity_reminder', 'personalized_suggestion']) {
      expect(await sendTo({ mode: 'single', userIds: [A] }, { title: 'x', body: 'y', data: { type } })).toEqual({ refused: true });
    }
  });

  it('a signed-in person can still send a test push to their own phone', () => {
    expect(requiredConsent('self', undefined)).toBeNull();
    expect(requiredConsent('self', { type: 'morning_explore' })).toBe('morning_explore');
  });

  it('every type used by a database trigger or job is classified', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { SOCIAL_PUSH_TYPES, LEGACY_ENGAGEMENT_TYPES, DAILY_PUSH_KINDS } = await import('../supabase/functions/send-push/policy');
    const known = new Set<string>([...SOCIAL_PUSH_TYPES, ...LEGACY_ENGAGEMENT_TYPES, ...DAILY_PUSH_KINDS]);
    const dirs = ['supabase/migrations', 'drizzle/migrations', 'db/proposals'];
    const found = new Set<string>();
    for (const d of dirs) for (const f of readdirSync(d).filter((x) => x.endsWith('.sql'))) {
      // send_local_time_push builds its data from p_kind (one of the daily kinds).
      // The data argument of each notify_user(...) call.
      for (const call of readFileSync(`${d}/${f}`, 'utf8').matchAll(/notify_user\(([\s\S]{0,600}?)\);/g)) {
        for (const m of call[1].matchAll(/'type',\s*'([a-z_]+)'/g)) found.add(m[1]);
      }
    }
    expect([...found].filter((t) => !known.has(t))).toEqual([]);
    expect(found.size).toBeGreaterThan(5);
  });
});

describe('CP9: APNs environment mismatch never deletes a valid token', () => {
  async function run(answers: Record<string, { ok: boolean; status: number; reason?: string }>, primary: 'production' | 'sandbox' = 'production') {
    const loaded = await loadRecipients(fakeDb(tables()), { mode: 'single', userIds: [C] }, null);
    if ('error' in loaded) throw new Error('unexpected');
    const calls: string[] = [];
    const result = await deliver(loaded, null, { title: 'x', body: 'y', data: { type: 'new_follower' } },
      async (_t, _r, env) => { calls.push(env); return answers[env]; }, () => undefined, 0, primary);
    return { result, calls };
  }

  it('a development (sandbox) token on a production-first server is delivered via sandbox and kept', async () => {
    const { result, calls } = await run({ production: { ok: false, status: 400, reason: 'BadDeviceToken' }, sandbox: { ok: true, status: 200 } });
    expect(calls).toEqual(['production', 'sandbox']);
    expect(result).toMatchObject({ sent: 1, staleIds: [], otherEnv: 1 });
  });

  it('a TestFlight/App Store token on a sandbox-first server is delivered via production and kept', async () => {
    const { result } = await run({ sandbox: { ok: false, status: 400, reason: 'BadDeviceToken' }, production: { ok: true, status: 200 } }, 'sandbox');
    expect(result).toMatchObject({ sent: 1, staleIds: [] });
  });

  it('removed only when both environments reject it, or the app was uninstalled', async () => {
    expect((await run({ production: { ok: false, status: 400, reason: 'BadDeviceToken' }, sandbox: { ok: false, status: 400, reason: 'BadDeviceToken' } })).result.staleIds).toEqual(['t4']);
    const gone = await run({ production: { ok: false, status: 410, reason: 'Unregistered' }, sandbox: { ok: true, status: 200 } });
    expect(gone.calls).toEqual(['production']);
    expect(gone.result.staleIds).toEqual(['t4']);
  });

  it('an unclear answer from the other environment keeps the token; a success is never sent twice', async () => {
    expect((await run({ production: { ok: false, status: 400, reason: 'BadDeviceToken' }, sandbox: { ok: false, status: 500, reason: 'InternalServerError' } })).result.staleIds).toEqual([]);
    const ok = await run({ production: { ok: true, status: 200 }, sandbox: { ok: true, status: 200 } });
    expect(ok.calls).toEqual(['production']);
  });
});
