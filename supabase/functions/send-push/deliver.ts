// Loading recipients and delivering one push to them. Takes the database
// client and the APNs sender as arguments, so tests run it with fakes
// (tests/sendPushDelivery.test.ts). No Deno or network APIs here.
import {
  allowedRecipients,
  apnsRequest,
  recipientTag,
  redactToken,
  type AccountPrefs,
  type ApnsRequest,
  type DailyPushKind,
  type TokenRow,
} from "./policy.ts";

// The supabase-js client, untyped here so tests can pass a fake.
// deno-lint-ignore no-explicit-any
type Db = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const MISSING = new Set(["42P01", "PGRST205"]);
const chunks = <T,>(xs: T[], n = 300): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export type Target = { mode: "single" | "multi" | "broadcast"; userIds: string[] };

export async function loadRecipients(
  db: Db,
  target: Target,
  consent: DailyPushKind | null,
): Promise<{ rows: TokenRow[]; prefs: AccountPrefs } | { error: unknown }> {
  const prefs: AccountPrefs = { pushDisabled: new Set(), consents: new Map() };

  // Which accounts: the named one(s), or for a broadcast everyone who gave
  // the required consent. Never every device regardless of consent.
  let userIds: string[];
  if (target.mode !== "broadcast") userIds = [...new Set(target.userIds)];
  else {
    if (!consent) return { error: "broadcast without consent" };
    const { data, error } = await db.from("notification_consents").select("user_id").eq("push_kind", consent);
    if (error) return { error };
    userIds = [...new Set((data ?? []).map((r: { user_id: string }) => r.user_id))] as string[];
  }
  if (userIds.length === 0) return { rows: [], prefs };

  const rows: TokenRow[] = [];
  for (const ids of chunks(userIds)) {
    const { data, error } = await db.from("device_tokens").select("id, token, user_id").in("user_id", ids);
    if (error) return { error };
    rows.push(...(data ?? []));
    const settings = await db.from("notification_settings").select("user_id").eq("push_enabled", false).in("user_id", ids);
    if (settings.error) {
      // Before the CP8 migration the switch doesn't exist: nobody has turned it off.
      if (!MISSING.has(settings.error.code)) return { error: settings.error };
    } else {
      for (const r of settings.data ?? []) prefs.pushDisabled.add(r.user_id);
    }
    if (consent) {
      // Fail closed: without the consent table no daily or manual push goes out.
      const c = await db.from("notification_consents").select("user_id, push_kind").eq("push_kind", consent).in("user_id", ids);
      if (c.error) return { error: c.error };
      for (const r of c.data ?? []) {
        if (!prefs.consents.has(r.user_id)) prefs.consents.set(r.user_id, new Set());
        prefs.consents.get(r.user_id)!.add(r.push_kind);
      }
    }
  }
  return { rows, prefs };
}

export type ApnsEnv = "production" | "sandbox";
export type SendFn = (token: string, request: ApnsRequest, env: ApnsEnv) => Promise<{ ok: boolean; status: number; reason?: string }>;

/**
 * Sends to every allowed device once. No retries of a failed delivery, so a
 * retried request can't stack duplicates (daily pushes also carry an
 * apns-collapse-id, so a repeat replaces rather than adds on the phone).
 *
 * APNs environments (CP9): Xcode development builds get sandbox tokens;
 * TestFlight and App Store builds get production tokens. A token sent to the
 * wrong environment is answered "BadDeviceToken" although it is valid, so a
 * BadDeviceToken from the primary environment is tried once in the other
 * one before anything is removed: valid tokens of either kind keep working
 * and are never deleted for an environment mismatch. Only "Unregistered"
 * (the app was removed) or BadDeviceToken from both environments removes a
 * device. Nothing is sent twice: the second attempt happens only when the
 * first was refused.
 */
export async function deliver(
  loaded: { rows: TokenRow[]; prefs: AccountPrefs },
  consent: DailyPushKind | null,
  input: { title: string; body: string; data?: Record<string, unknown> },
  send: SendFn,
  log: (msg: string, ...rest: unknown[]) => void = console.error,
  nowSeconds = Math.floor(Date.now() / 1000),
  primaryEnv: ApnsEnv = "production",
): Promise<{ sent: number; eligible: number; skipped: number; staleIds: string[]; otherEnv: number }> {
  const tokens = allowedRecipients(loaded.rows, loaded.prefs, consent);
  const tags = new Map<string, string>();
  const staleIds: string[] = [];
  const secondary: ApnsEnv = primaryEnv === "production" ? "sandbox" : "production";
  let sent = 0;
  let otherEnv = 0;
  for (const row of tokens) {
    if (!tags.has(row.user_id)) tags.set(row.user_id, await recipientTag(row.user_id));
    const request = apnsRequest(input, tags.get(row.user_id)!, nowSeconds);
    let result = await send(row.token, request, primaryEnv);
    if (!result.ok && result.reason === "BadDeviceToken") {
      const retry = await send(row.token, request, secondary);
      if (retry.ok) otherEnv++;
      result = retry.ok || retry.reason !== "BadDeviceToken" ? retry : result;
      if (!retry.ok && retry.reason !== "BadDeviceToken") {
        log(`APNs send failed for token ${redactToken(row.token)} in both environments:`, retry.status, retry.reason);
        continue; // unclear in the other environment: keep the device
      }
    }
    if (result.ok) sent++;
    else {
      log(`APNs send failed for token ${redactToken(row.token)}:`, result.status, result.reason);
      if (result.reason === "Unregistered" || result.reason === "BadDeviceToken") staleIds.push(row.id);
    }
  }
  return { sent, eligible: tokens.length, skipped: loaded.rows.length - tokens.length, staleIds, otherEnv };
}
