// CP26 PROPOSAL - not deployed. Asks an AI model where one item's food, coffee, wine or trip is from, when
// the app's own rules (src/lib/geo/classify.ts) found nothing. Signed-in callers only; counted against the
// same per-user daily AI allowance as recipe scans (ai_scan_try_consume, already in production).
//
// Privacy: the request carries only the item's kind and name and, for wines, the producer, label name and
// vineyard. Never notes, ratings, photos, addresses, coordinates, Apple Maps data, account identifiers, the
// roaster (a roaster's city is not where its coffee grew) or grape varieties (a grape is grown everywhere).
// Nothing is stored. The answer is only a suggestion: the app accepts it only if it names a place in its own
// catalog, shows it as "Suggested", and writes nothing until the person taps Use.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DAILY_LIMIT = 20;
const KINDS = {
  restaurants: "the cuisine a restaurant serves (where its food comes from - never where the restaurant is)",
  coffee_beans: "where a coffee's beans were grown (never where it was roasted)",
  wines: "where a wine was made (its region, else its country)",
  travel: "the country, state, province or region a destination is in",
} as const;
type Kind = keyof typeof KINDS;

const SYSTEM = `You classify ONE item's geography for a personal journal. Answer with JSON only:
{"place": string|null, "confidence": "high"|"low", "evidence": string}
Rules:
- "place" is one of: a country ("Italy"), "Region, Country" ("Tuscany, Italy", "Bordeaux, France", "Yirgacheffe, Ethiopia"),
  or a multi-country region ("Middle East", "Balkans", "Scandinavia", "Mediterranean").
- Only answer when the item's own name (or, for wines, producer/label/vineyard) identifies the place beyond reasonable doubt.
- Never infer from a grape variety, a generic product type, a style or a brand's location. "Pinot Noir" alone -> null.
- For restaurants, give the cuisine's origin, not the restaurant's location. For coffee, the growing origin, not the roaster.
- If two places are plausible, or you are unsure, return {"place": null, "confidence": "low"}.
- Never invent a place.`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
const str = (v: unknown, max = 120): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Please sign in." }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anon = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: userData, error: userError } = await anon.auth.getUser(jwt);
    if (userError || !userData?.user) return json({ error: "Please sign in." }, 401);

    const body = await req.json().catch(() => null);
    const kind = (typeof body?.preset === "string" && body.preset in KINDS ? body.preset : null) as Kind | null;
    const name = str(body?.name);
    if (!kind || !name) return json({ error: "Nothing to classify." }, 400);
    // Only these details, and only for wines. Anything else in the request is ignored.
    const details = kind === "wines"
      ? { producer: str(body?.details?.producer), wineName: str(body?.details?.wineName), vineyard: str(body?.details?.vineyard) }
      : {};

    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) return json({ error: "Suggestions aren't available right now." }, 503);
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: allowed, error: limitError } = await admin.rpc("ai_scan_try_consume", { p_user_id: userData.user.id, p_daily_limit: DAILY_LIMIT });
    if (limitError) return json({ error: "Suggestions aren't available right now." }, 503);
    if (!allowed) return json({ place: null, limited: true });

    const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": apiKey },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        temperature: 0,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: JSON.stringify({ task: KINDS[kind], name, ...details }) },
        ],
        response_format: { type: "json_object" },
      }),
    });
    if (!resp.ok) {
      console.error("AI gateway error:", resp.status);
      return json({ place: null });
    }
    const out = await resp.json();
    let parsed: { place?: unknown; confidence?: unknown } = {};
    try { parsed = JSON.parse(out?.choices?.[0]?.message?.content ?? "{}"); } catch { /* treated as no answer */ }
    const place = str(parsed.place, 80);
    return json({ place: parsed.confidence === "high" && place ? place : null });
  } catch (err) {
    console.error("classify-geography error:", err);
    return json({ place: null });
  }
});
