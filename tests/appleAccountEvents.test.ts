// @vitest-environment node
//
// Sign in with Apple server-to-server notifications (CP10): JWS verification with a locally generated
// key standing in for Apple's (Apple's real keys and notifications can't be used here), and the
// database handler on an in-process copy of every migration plus the proposals. Nothing is sent to Apple.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetAppleKeyCache, verifyAppleNotification } from '../supabase/functions/apple-account-events/events';
import { replayMigrations } from './fixtures/replayMigrations';

const b64url = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');
let priv: CryptoKey;
let jwk: JsonWebKey;
let otherPriv: CryptoKey;
const NOW = 1_800_000_000;
const AUD = ['com.afiyeat.app', 'com.afiyeat.web'];

async function sign(claims: Record<string, unknown>, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const header = b64url(JSON.stringify({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1' }));
  const body = b64url(JSON.stringify(claims));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', opts.key ?? priv, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(sig))}`;
}
const claims = (over: Record<string, unknown> = {}, events: unknown = JSON.stringify({ type: 'consent-revoked', sub: '001.abc.123', event_time: NOW - 10 })) => ({
  iss: 'https://appleid.apple.com', aud: 'com.afiyeat.app', iat: NOW - 5, jti: 'jti-1', events, ...over,
});
let keyFetches = 0;
const fetchKeys = async () => { keyFetches++; return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256' }] })); };

beforeAll(async () => {
  const gen = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
  const pair = await gen();
  priv = pair.privateKey;
  jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  otherPriv = (await gen()).privateKey;
});
beforeEach(() => { resetAppleKeyCache(); keyFetches = 0; });

describe('verifying Apple notifications', () => {
  it('accepts a correctly signed consent-revoked notification ("events" as Apple sends it: a JSON string)', async () => {
    const r = await verifyAppleNotification(await sign(claims()), AUD, fetchKeys, NOW);
    expect(r).toEqual({ ok: true, event: { type: 'consent-revoked', sub: '001.abc.123', eventTime: NOW - 10, jti: 'jti-1', aud: 'com.afiyeat.app' } });
  });

  it('accepts account-deleted (and the older "account-delete" spelling) and email events, with events as an object', async () => {
    for (const [t, want] of [['account-deleted', 'account-deleted'], ['account-delete', 'account-deleted'], ['email-disabled', 'email-disabled'], ['email-enabled', 'email-enabled']]) {
      const r = await verifyAppleNotification(await sign(claims({}, { type: t, sub: 's1' })), AUD, fetchKeys, NOW);
      expect(r.ok && r.event.type).toBe(want);
    }
  });

  it('refuses forged, altered, foreign or stale notifications', async () => {
    const reason = async (jws: string) => {
      const r = await verifyAppleNotification(jws, AUD, fetchKeys, NOW);
      return r.ok ? 'ok' : r.reason;
    };
    expect(await reason(await sign(claims(), { key: otherPriv }))).toBe('bad signature');
    const good = await sign(claims());
    const [h, , s] = good.split('.');
    expect(await reason(`${h}.${b64url(JSON.stringify(claims({ aud: 'com.afiyeat.app', jti: 'other' })))}.${s}`)).toBe('bad signature');
    expect(await reason(await sign(claims({ iss: 'https://evil.example' })))).toBe('unexpected issuer');
    expect(await reason(await sign(claims({ aud: 'com.someone.else' })))).toBe('unexpected audience');
    expect(await reason(await sign(claims({ iat: NOW - 8 * 24 * 3600 })))).toBe('stale or future notification');
    expect(await reason(await sign(claims({ jti: undefined })))).toBe('missing jti');
    expect(await reason(await sign(claims({}, { type: 'something-new', sub: 's' })))).toBe('unknown event type');
    expect(await reason(await sign(claims({}, { type: 'consent-revoked' })))).toBe('missing subject');
    expect(await reason(await sign(claims(), { alg: 'HS256' }))).toBe('unexpected algorithm');
    expect(await reason(await sign(claims(), { kid: 'unknown' }))).toBe('unknown key');
    expect(await reason('not.a')).toBe('not a JWS');
    expect(await reason(undefined as unknown as string)).toBe('payload missing');
  });

  it("caches Apple's keys and refetches once when a new key id appears", async () => {
    await verifyAppleNotification(await sign(claims()), AUD, fetchKeys, NOW);
    await verifyAppleNotification(await sign(claims()), AUD, fetchKeys, NOW + 10);
    expect(keyFetches).toBe(1);
    await verifyAppleNotification(await sign(claims(), { kid: 'rotated' }), AUD, fetchKeys, NOW + 20);
    expect(keyFetches).toBe(2);
  });
});

describe('handling an event (handle_apple_account_event)', () => {
  let db: PGlite;
  const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
  const U = '76000000-0000-4000-8000-000000000001', OTHER = '76000000-0000-4000-8000-000000000002';
  const handle = (jti: string, type: string, sub: string) =>
    q<{ r: Record<string, unknown> }>(`SELECT handle_apple_account_event($1, $2, $3, now()) AS r`, [jti, type, sub]).then((r) => r[0].r);

  beforeAll(async () => {
    db = await replayMigrations();
    await db.exec(`
      CREATE TABLE auth.identities (id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, provider text NOT NULL, provider_id text, identity_data jsonb);
      CREATE TABLE auth.sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL);
      CREATE TABLE auth.refresh_tokens (id bigserial PRIMARY KEY, user_id varchar(255), session_id uuid);`);
    await db.exec(readFileSync(new URL('../db/proposals/social_sign_in/apple_account_events.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../db/proposals/social_sign_in/apple_account_events.sql', import.meta.url), 'utf8'));
    for (const u of [U, OTHER]) {
      await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [u, `${u}@example.test`]);
      await q(`INSERT INTO auth.sessions (user_id) VALUES ($1)`, [u]);
      await q(`INSERT INTO auth.refresh_tokens (user_id) VALUES ($1)`, [u]);
      await q(`INSERT INTO device_tokens (user_id, token, platform) VALUES ($1, $2, 'ios')`, [u, `${u.slice(-1)}`.repeat(64)]);
    }
    await q(`INSERT INTO auth.identities (id, user_id, provider, provider_id, identity_data) VALUES ('a1', $1, 'apple', 'sub-u', '{"sub":"sub-u"}')`, [U]);
  }, 180_000);
  afterAll(async () => { await db?.close(); });

  it('consent revoked: ends every session of THAT account and removes its device registrations; data stays', async () => {
    await q(`INSERT INTO restaurants (user_id, name) VALUES ($1, 'Kept')`, [U]);
    expect(await handle('j1', 'consent-revoked', 'sub-u')).toEqual({ duplicate: false, action: 'sessions_ended', linked: true });
    expect(await q(`SELECT 1 FROM auth.sessions WHERE user_id = $1`, [U])).toEqual([]);
    expect(await q(`SELECT 1 FROM auth.refresh_tokens WHERE user_id = $1`, [U])).toEqual([]);
    expect(await q(`SELECT 1 FROM device_tokens WHERE user_id = $1`, [U])).toEqual([]);
    expect((await q(`SELECT 1 FROM restaurants WHERE user_id = $1`, [U])).length).toBe(1);
    // Nobody else is touched.
    expect((await q(`SELECT 1 FROM auth.sessions WHERE user_id = $1`, [OTHER])).length).toBe(1);
    expect((await q(`SELECT 1 FROM device_tokens WHERE user_id = $1`, [OTHER])).length).toBe(1);
  });

  it('each notification is processed once; the raw Apple subject is never stored', async () => {
    expect(await handle('j1', 'consent-revoked', 'sub-u')).toEqual({ duplicate: true });
    const rows = await q<{ apple_subject_sha256: string }>(`SELECT apple_subject_sha256 FROM apple_account_events`);
    expect(JSON.stringify(rows)).not.toContain('sub-u');
  });

  it('email events are recorded only; unknown subjects are recorded as no linked account', async () => {
    expect(await handle('j2', 'email-disabled', 'sub-u')).toMatchObject({ action: 'recorded', linked: true });
    expect(await handle('j3', 'account-deleted', 'nobody')).toMatchObject({ action: 'no_linked_account', linked: false });
  });

  it('only the service role can use it', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET ROLE ${role}`);
      let err = '';
      try { await q(`SELECT handle_apple_account_event('x', 'consent-revoked', 's', now())`); } catch (e) { err = (e as Error).message; }
      try { await q(`SELECT * FROM apple_account_events`); } catch (e) { err += (e as Error).message; }
      await db.exec(`RESET ROLE`);
      expect(err).toMatch(/permission denied.*permission denied/s);
    }
  });
});
