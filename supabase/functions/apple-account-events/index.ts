import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyAppleNotification } from "./events.ts";

// Sign in with Apple server-to-server notifications (CP10). Register this function's URL as
// the "Server-to-Server Notification Endpoint" for the primary App ID in Apple Developer.
//
// What happens (db/proposals/social_sign_in/apple_account_events.sql):
//   consent-revoked / account-deleted -> every session of the linked Afiyeat account is ended and
//     its device registrations removed, so the app returns to signed-out and no pushes go out.
//     The account and its data are NOT deleted automatically: Apple asks apps to update their
//     records "according to your process", and an Afiyeat account can have other sign-in methods.
//     The event is recorded for the owner (a deleted Apple Account with no other sign-in method
//     leaves an account nobody can sign in to; deleting it is an owner decision).
//     Late or out-of-order revocations only end sessions/devices that existed at the event time, and
//     are ignored if the person signed in with Apple again after it (CP15).
//     An access token issued before the event stays valid until it expires (JWT expiry, 1 hour by
//     default); GoTrue endpoints refuse it, and session_liveness.sql makes device registration and
//     account setup refuse it too.
//   email-disabled / email-enabled -> recorded only (Afiyeat sends no marketing email; while forwarding
//     is off, reset/sign-in emails to the relay address don't arrive, so that person uses Apple).
// Apple's keys unreachable -> 503 so Apple retries; an invalid notification -> 400 (no retry).
// Each notification is processed once (by its jti). Nothing from the payload is logged.
//
// Secrets: APPLE_CLIENT_IDS (bundle id + web Services ID, comma-separated; same as delete-account).

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const audiences = (Deno.env.get("APPLE_CLIENT_IDS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (audiences.length === 0) return new Response(JSON.stringify({ error: "not_configured" }), { status: 503 });
  let body: { payload?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
  }
  const verified = await verifyAppleNotification(body?.payload, audiences, fetch).catch(() => ({ ok: false as const, reason: "verification error" }));
  if (!verified.ok) {
    if ("retry" in verified && verified.retry) {
      // Our side couldn't check it (Apple's keys unreachable): ask Apple to send it again.
      console.warn("apple-account-events: Apple keys unavailable, asking Apple to retry");
      return new Response(JSON.stringify({ error: "retry_later" }), { status: 503 });
    }
    console.warn(`apple-account-events: refused (${verified.reason})`);
    return new Response(JSON.stringify({ error: "invalid_notification" }), { status: 400 });
  }
  const { type, sub, eventTime, jti } = verified.event;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("handle_apple_account_event", {
    p_jti: jti,
    p_type: type,
    p_sub: sub,
    p_event_time: eventTime ? new Date(eventTime * (eventTime > 1e12 ? 1 : 1000)).toISOString() : null,
  });
  if (error) {
    console.error("apple-account-events: could not record event", error.message);
    return new Response(JSON.stringify({ error: "retry_later" }), { status: 500 }); // Apple retries
  }
  console.log(`apple-account-events: ${type} ${(data as { action?: string })?.action ?? ""}`);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
});
