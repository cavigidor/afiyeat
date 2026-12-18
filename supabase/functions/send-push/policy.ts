// Who a push may go to, and what it carries. Pure functions with no Deno or
// network APIs, so the same file runs in the Edge Function and in the app's
// unit tests (tests/sendPushPolicy.test.ts).
//
// Rules (CP8):
//  - The account-wide switch (notification_settings.push_enabled = false)
//    stops every push to that account: social, daily and manual.
//  - The three daily engagement pushes need the account's consent row for
//    that push (notification_consents). The scheduler already checks this;
//    send-push checks it again so no other caller can skip it.
//  - Manual admin sends are engagement content, so they must name one of the
//    daily consents (consent_kind) and only reach accounts that gave it.
//    There is no admin path that ignores consent any more.
//  - Every push carries a recipient tag (a hash of the account id), so the
//    app can refuse to open a push meant for a different account that was
//    signed in on the phone before.

export const DAILY_PUSH_KINDS = ['good_morning_fun_fact', 'morning_explore', 'evening_explore'] as const;
export type DailyPushKind = (typeof DAILY_PUSH_KINDS)[number];

export function isDailyKind(kind: unknown): kind is DailyPushKind {
  return typeof kind === 'string' && (DAILY_PUSH_KINDS as readonly string[]).includes(kind);
}

export interface TokenRow {
  id: string;
  user_id: string;
  token: string;
}

export interface AccountPrefs {
  /** Accounts whose account-wide switch is off. */
  pushDisabled: Set<string>;
  /** Account id -> daily pushes it consented to. */
  consents: Map<string, Set<string>>;
}

export type SendMode = 'internal' | 'admin' | 'self';

/**
 * Social and transactional pushes: sent because of something another person
 * did that concerns you. Every database caller of notify_user was checked
 * (CP9); these are the only non-engagement types. Anything else is
 * engagement and needs one of the daily consents - including the retired
 * legacy jobs (good_morning_treat, daily_prompt, personalized_suggestion,
 * weekly_digest, inactivity_reminder) and any type added later without being
 * listed here, so a forgotten type fails closed instead of bypassing consent.
 */
export const SOCIAL_PUSH_TYPES = ['new_follower', 'follow_request', 'follow_accepted', 'shared_list_activity', 'friend_visited_your_to_go'] as const;
export const LEGACY_ENGAGEMENT_TYPES = ['good_morning_treat', 'daily_prompt', 'personalized_suggestion', 'weekly_digest', 'weekly_suggestions', 'inactivity_reminder'] as const;

export function isSocialType(type: unknown): boolean {
  return typeof type === 'string' && (SOCIAL_PUSH_TYPES as readonly string[]).includes(type);
}

/**
 * The push's consent requirement: a daily push kind (from data.type, or for
 * admin sends the required consent_kind), null for social/transactional, or
 * 'invalid' when it must not be sent at all.
 *  - admin: must name a daily consent.
 *  - internal (notify_user): social types, or a daily kind; everything else refused.
 *  - self (a signed-in person testing their own phone): allowed unless it
 *    claims to be a daily push, which then needs that consent.
 */
export function requiredConsent(mode: SendMode, data: Record<string, unknown> | undefined, consentKind?: unknown): DailyPushKind | null | 'invalid' {
  if (mode === 'admin') return isDailyKind(consentKind) ? consentKind : 'invalid';
  const type = data?.type;
  if (isDailyKind(type)) return type;
  if (mode === 'self') return null;
  return isSocialType(type) ? null : 'invalid';
}

/** The device rows a push may actually go to. */
export function allowedRecipients(rows: TokenRow[], prefs: AccountPrefs, consent: DailyPushKind | null): TokenRow[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (seen.has(r.token)) return false; // one delivery per device
    seen.add(r.token);
    if (prefs.pushDisabled.has(r.user_id)) return false;
    if (consent && !prefs.consents.get(r.user_id)?.has(consent)) return false;
    return true;
  });
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The screen a tapped push opens. Only known screens; anything else, and
 * every daily push, opens Explore (the Home screen no longer exists).
 * Duplicated in src/lib/pushRoutes.ts for the app; a test keeps them equal.
 */
export function routeForPush(data: Record<string, unknown> | undefined): string {
  const id = (k: string) => {
    const v = data?.[k];
    return typeof v === 'string' && new RegExp(`^${UUID}$`, 'i').test(v) ? v : null;
  };
  switch (data?.type) {
    case 'new_follower':
      return id('follower_id') ? `/u/${id('follower_id')}` : '/activity';
    case 'follow_request':
      return '/activity';
    case 'follow_accepted':
      return id('following_id') ? `/u/${id('following_id')}` : '/activity';
    case 'shared_list_activity':
      return id('list_id') ? `/my-lists/shared/${id('list_id')}` : '/my-lists';
    case 'friend_visited_your_to_go':
      return '/my-list';
    default:
      return '/explore';
  }
}

/** Hex SHA-256 of the account id, shortened. Not secret; only has to differ between accounts. */
export async function recipientTag(userId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`afiyeat-push:${userId}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ApnsRequest {
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Daily pushes that can't be delivered within this long are dropped by APNs. */
export const DAILY_PUSH_TTL_SECONDS = 3 * 60 * 60;

export function apnsRequest(
  input: { title: string; body: string; data?: Record<string, unknown> },
  rcpt: string,
  nowSeconds: number,
): ApnsRequest {
  const data = { ...(input.data ?? {}) };
  const collapse = typeof data.collapse_id === 'string' && data.collapse_id.length <= 64 ? data.collapse_id : null;
  delete data.collapse_id;
  const headers: Record<string, string> = {
    'apns-push-type': 'alert',
    'apns-priority': isDailyKind(data.type) ? '5' : '10',
  };
  if (collapse) headers['apns-collapse-id'] = collapse;
  if (isDailyKind(data.type)) headers['apns-expiration'] = String(nowSeconds + DAILY_PUSH_TTL_SECONDS);
  return {
    headers,
    body: {
      aps: { alert: { title: input.title, body: input.body }, sound: 'default' },
      ...data,
      route: routeForPush(data),
      rcpt,
    },
  };
}

/** For logs: never the whole device token. */
export function redactToken(token: string): string {
  return token.length <= 8 ? '…' : `${token.slice(0, 6)}…`;
}
