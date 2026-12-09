// Sign in with Apple server-to-server notifications (CP10).
// https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts
//
// Apple POSTs { "payload": "<JWS>" } when a person who signed in with Apple
//   - stops using Apple with Afiyeat ("consent-revoked"),
//   - deletes their Apple Account ("account-deleted"; Apple's docs also show "account-delete"),
//   - turns Hide My Email forwarding off or on ("email-disabled" / "email-enabled").
// This module verifies the JWS against Apple's published keys and returns the event. It holds no
// secrets and never logs the payload. Dependency-free (Web Crypto + fetch) so the same file runs in
// the Deno Edge Function and in the Node tests (tests/appleAccountEvents.test.ts).

export const APPLE_ISSUER = 'https://appleid.apple.com';
export const APPLE_KEYS_URL = 'https://appleid.apple.com/auth/keys';
/** Notifications older than this are refused (Apple retries for a while; replays beyond it are suspicious). */
export const MAX_AGE_SECONDS = 7 * 24 * 3600;

export type AppleEventType = 'consent-revoked' | 'account-deleted' | 'email-disabled' | 'email-enabled';

export interface AppleAccountEvent {
  type: AppleEventType;
  /** The Apple identity subject (same value as the identity's provider id). */
  sub: string;
  eventTime: number | null;
  /** Unique id of the notification; used to process each once. */
  jti: string;
  aud: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
type Jwk = JsonWebKey & { kid?: string; alg?: string };

const b64urlToBytes = (s: string) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const parseJson = (bytes: Uint8Array): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};

let keyCache: { keys: Jwk[]; at: number } | null = null;

/** Apple's key list couldn't be fetched: a temporary failure, so Apple should retry. */
export class AppleKeysUnavailable extends Error {}

async function appleKeys(fetchImpl: Fetch, now: number, refresh = false): Promise<Jwk[]> {
  if (!refresh && keyCache && now - keyCache.at < 3600) return keyCache.keys;
  // An unknown key id forces a refresh, but at most once a minute, so junk notifications can't
  // make this function hammer Apple.
  if (refresh && keyCache && now - keyCache.at < 60) return keyCache.keys;
  let body: { keys?: Jwk[] };
  try {
    const res = await fetchImpl(APPLE_KEYS_URL, { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = (await res.json()) as { keys?: Jwk[] };
  } catch (err) {
    throw new AppleKeysUnavailable(`Apple keys unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(body.keys) || body.keys.length === 0) throw new AppleKeysUnavailable('Apple keys unavailable: empty list');
  keyCache = { keys: body.keys, at: now };
  return keyCache.keys;
}

/** Test hook. */
export function resetAppleKeyCache(): void {
  keyCache = null;
}

const NORMALISE: Record<string, AppleEventType> = {
  'consent-revoked': 'consent-revoked',
  'account-deleted': 'account-deleted',
  'account-delete': 'account-deleted',
  'email-disabled': 'email-disabled',
  'email-enabled': 'email-enabled',
};

export type VerifyResult =
  | { ok: true; event: AppleAccountEvent }
  /** retry: the failure was on our side (Apple's keys unreachable); answer 503 so Apple sends it again. */
  | { ok: false; reason: string; retry?: boolean };

/** Verifies the notification JWS (RS256, Apple's key by kid) and its claims. */
export async function verifyAppleNotification(
  jws: unknown,
  allowedAudiences: string[],
  fetchImpl: Fetch,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  if (typeof jws !== 'string' || jws.length > 16384) return { ok: false, reason: 'payload missing' };
  const parts = jws.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'not a JWS' };
  const header = parseJson(b64urlToBytes(parts[0]));
  const claims = parseJson(b64urlToBytes(parts[1]));
  if (!header || !claims) return { ok: false, reason: 'unreadable JWS' };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, reason: 'unexpected algorithm' };

  let jwk: Jwk | undefined;
  try {
    let keys = await appleKeys(fetchImpl, nowSeconds);
    jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await appleKeys(fetchImpl, nowSeconds, true); // Apple rotated its keys
      jwk = keys.find((k) => k.kid === header.kid);
    }
  } catch (err) {
    if (err instanceof AppleKeysUnavailable) return { ok: false, reason: 'Apple keys unavailable', retry: true };
    throw err;
  }
  if (!jwk) return { ok: false, reason: 'unknown key' };
  const key = await crypto.subtle.importKey(
    'jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) return { ok: false, reason: 'bad signature' };

  if (claims.iss !== APPLE_ISSUER) return { ok: false, reason: 'unexpected issuer' };
  const aud = typeof claims.aud === 'string' ? claims.aud : '';
  if (!allowedAudiences.includes(aud)) return { ok: false, reason: 'unexpected audience' };
  const iat = typeof claims.iat === 'number' ? claims.iat : NaN;
  if (!Number.isFinite(iat) || iat > nowSeconds + 300 || nowSeconds - iat > MAX_AGE_SECONDS) return { ok: false, reason: 'stale or future notification' };
  const jti = typeof claims.jti === 'string' && claims.jti.length <= 200 ? claims.jti : '';
  if (!jti) return { ok: false, reason: 'missing jti' };

  // "events" is a JSON object, or (as Apple actually sends it) a JSON string.
  let events: unknown = claims.events;
  if (typeof events === 'string') {
    try { events = JSON.parse(events); } catch { return { ok: false, reason: 'unreadable events' }; }
  }
  const e = events as Record<string, unknown> | null;
  const type = e && typeof e.type === 'string' ? NORMALISE[e.type] : undefined;
  const sub = e && typeof e.sub === 'string' && e.sub.length <= 255 ? e.sub : '';
  if (!type) return { ok: false, reason: 'unknown event type' };
  if (!sub) return { ok: false, reason: 'missing subject' };
  const t = e && (typeof e.event_time === 'number' ? e.event_time : Number(e.event_time));
  return { ok: true, event: { type, sub, eventTime: Number.isFinite(t) ? (t as number) : null, jti, aud } };
}
