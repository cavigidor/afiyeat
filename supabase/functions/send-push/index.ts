import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SignJWT, importPKCS8 } from "https://esm.sh/jose@5";
import { requiredConsent } from "./policy.ts";
import { deliver, loadRecipients, type ApnsEnv } from "./deliver.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- APNs config (set these as Supabase Edge Function secrets) ---
// APNS_KEY           full contents of the .p8 private key file
// APNS_KEY_ID        the Key ID shown when you created the key
// APNS_TEAM_ID       your Apple Developer Team ID (A7V4PN4DWK for this project)
// APNS_BUNDLE_ID     app bundle id (com.afiyeat.app)
// APNS_ENV           which environment to try first: "production" for TestFlight
//                    and App Store builds, "sandbox" (or unset) for Xcode
//                    development builds. The other one is tried on BadDeviceToken.
const APNS_KEY_ID = Deno.env.get("APNS_KEY_ID") ?? "";
const APNS_TEAM_ID = Deno.env.get("APNS_TEAM_ID") ?? "";
const APNS_BUNDLE_ID = Deno.env.get("APNS_BUNDLE_ID") ?? "com.afiyeat.app";
// The environment tried first. Tokens from the other environment still work
// (deliver.ts tries it once on BadDeviceToken), so this setting can't strand
// existing users either way. Unset keeps today's behaviour (sandbox first);
// set "production" for TestFlight/App Store builds (CP9).
const APNS_PRIMARY_ENV: ApnsEnv = Deno.env.get("APNS_ENV") === "production" ? "production" : "sandbox";
const APNS_HOSTS: Record<ApnsEnv, string> = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};

interface SendPushRequest {
  user_id?: string;
  user_ids?: string[];
  broadcast?: boolean;
  /** Admin sends only: which daily consent the recipients must have given. */
  consent_kind?: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

// APNs provider tokens are valid up to 1 hour; cache and reuse within
// this warm function instance instead of re-signing on every call.
let cachedApnsJwt: { token: string; issuedAt: number } | null = null;

async function getApnsJwt(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedApnsJwt && now - cachedApnsJwt.issuedAt < 45 * 60) {
    return cachedApnsJwt.token;
  }
  const pkcs8 = Deno.env.get("APNS_KEY")!.replace(/\\n/g, "\n");
  const privateKey = await importPKCS8(pkcs8, "ES256");
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: APNS_KEY_ID })
    .setIssuedAt(now)
    .setIssuer(APNS_TEAM_ID)
    .sign(privateKey);
  cachedApnsJwt = { token, issuedAt: now };
  return token;
}

async function sendToDevice(
  deviceToken: string,
  apnsJwt: string,
  request: { headers: Record<string, string>; body: Record<string, unknown> },
  env: ApnsEnv,
): Promise<{ ok: boolean; status: number; reason?: string }> {
  const res = await fetch(`${APNS_HOSTS[env]}/3/device/${deviceToken}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${apnsJwt}`,
      "apns-topic": APNS_BUNDLE_ID,
      ...request.headers,
    },
    body: JSON.stringify(request.body),
  });

  if (res.ok) return { ok: true, status: res.status };

  let reason: string | undefined;
  try {
    const body = await res.json();
    reason = body?.reason;
  } catch {
    // ignore parse failure
  }
  return { ok: false, status: res.status, reason };
}

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Which device_tokens rows a request is allowed to send to.
//   - "single": exactly one user_id (self-serve test push, or notify_user()
//     targeting one person).
//   - "multi": an explicit list of user_ids (admin-triggered, targeted).
//   - "broadcast": every row in device_tokens, regardless of user (admin-
//     triggered, everyone).
type Caller = "internal" | "admin" | "self";
type AuthResult =
  | { ok: true; caller: Caller; mode: "single"; targetUserId: string }
  | { ok: true; caller: Caller; mode: "multi"; targetUserIds: string[] }
  | { ok: true; caller: Caller; mode: "broadcast" }
  | { ok: false; status: number; error: string };

// This function has `verify_jwt = false` in config.toml, so it does its own
// auth below rather than relying on the API gateway. Three ways in:
//   1. x-internal-secret header matching INTERNAL_PUSH_SECRET - used by
//      notify_user() (a Postgres trigger/cron function) to send a push to
//      *any single* user_id. Deliberately a narrow, single-purpose secret
//      rather than the service-role key, so a leak of it can only ever be
//      used to send push notifications, not read/write the whole database.
//   2. x-admin-secret header matching ADMIN_PUSH_SECRET (CP8: must name a
//      consent_kind and only reaches accounts that gave that consent) - a separate,
//      Cem-only secret (never used by any DB trigger/cron) for manually
//      pushing a message from a terminal or from Claude, to either every
//      device (broadcast: true) or a specific list of user_ids. Kept
//      distinct from INTERNAL_PUSH_SECRET so this manual/broadcast path
//      can be rotated independently without touching the automated one.
//   3. A regular Supabase auth JWT - a logged-in user hitting this directly
//      can only ever send a test push to themselves.
async function authorizeRequest(req: Request): Promise<AuthResult> {
  const internalSecret = req.headers.get("x-internal-secret");
  const expectedInternalSecret = Deno.env.get("INTERNAL_PUSH_SECRET");
  if (expectedInternalSecret && internalSecret === expectedInternalSecret) {
    const body = await req.json().catch(() => ({}));
    if (!body.user_id) {
      return { ok: false, status: 400, error: "user_id is required" };
    }
    return { ok: true, caller: "internal", mode: "single", targetUserId: body.user_id };
  }

  const adminSecret = req.headers.get("x-admin-secret");
  const expectedAdminSecret = Deno.env.get("ADMIN_PUSH_SECRET");
  if (expectedAdminSecret && adminSecret === expectedAdminSecret) {
    const body: SendPushRequest = await req.json().catch(() => ({} as SendPushRequest));
    if (body.broadcast) {
      return { ok: true, caller: "admin", mode: "broadcast" };
    }
    if (Array.isArray(body.user_ids) && body.user_ids.length > 0) {
      return { ok: true, caller: "admin", mode: "multi", targetUserIds: body.user_ids };
    }
    if (body.user_id) {
      return { ok: true, caller: "admin", mode: "single", targetUserId: body.user_id };
    }
    return {
      ok: false,
      status: 400,
      error: "Provide broadcast: true, user_ids: [...], or user_id",
    };
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) {
    return { ok: false, status: 401, error: "Missing authorization" };
  }

  const anonClient = createClient(supabaseUrl, supabaseAnonKey);
  const { data, error } = await anonClient.auth.getUser(jwt);
  if (error || !data.user) {
    return { ok: false, status: 401, error: "Invalid authorization" };
  }

  return { ok: true, caller: "self", mode: "single", targetUserId: data.user.id };
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Read the body once for auth (internal-secret path needs user_id from
    // it), then again for the real payload - Request bodies can only be
    // consumed once, so clone before authorizeRequest touches it.
    const bodyForAuth = req.clone();
    const auth = await authorizeRequest(bodyForAuth);
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: auth.status,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }
    const body: SendPushRequest = await req.json();
    if (!body.title || !body.body) {
      return new Response(JSON.stringify({ error: "title and body are required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    // CP8: consent and the account-wide switch, enforced here for every caller.
    const consent = requiredConsent(auth.caller, body.data, body.consent_kind);
    if (consent === "invalid") {
      // Engagement content without a consent to check (manual sends without
      // consent_kind, retired legacy jobs, unknown types): refused, not sent.
      console.warn(`send-push: refused ${auth.caller} push of type ${String(body.data?.type ?? "(none)")}`);
      return new Response(
        JSON.stringify({ error: auth.caller === "admin"
          ? "Manual sends must name consent_kind: good_morning_fun_fact, morning_explore or evening_explore"
          : "This notification type needs consent and is not sent" }),
        { status: auth.caller === "admin" ? 400 : 200, headers: { "Content-Type": "application/json", ...corsHeaders } },
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const target = auth.mode === "single"
      ? { mode: "single" as const, userIds: [auth.targetUserId] }
      : auth.mode === "multi"
        ? { mode: "multi" as const, userIds: auth.targetUserIds }
        : { mode: "broadcast" as const, userIds: [] };
    const loaded = await loadRecipients(supabase, target, consent);
    if ("error" in loaded) {
      console.error("send-push: could not load recipients:", loaded.error);
      return new Response(JSON.stringify({ error: "Failed to load device tokens" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const apnsJwt = loaded.rows.length ? await getApnsJwt() : "";
    const result = await deliver(
      loaded, consent, body,
      (token, request, env) => sendToDevice(token, apnsJwt, request, env),
      console.error, Math.floor(Date.now() / 1000), APNS_PRIMARY_ENV,
    );
    if (result.staleIds.length > 0) {
      await supabase.from("device_tokens").delete().in("id", result.staleIds);
    }

    return new Response(
      JSON.stringify({ success: true, sent: result.sent, total: result.eligible, skipped: result.skipped, other_env: result.otherEnv, removed_stale: result.staleIds.length }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } },
    );
  } catch (error) {
    console.error("Error in send-push function:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
};

serve(handler);
