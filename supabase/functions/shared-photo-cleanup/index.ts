import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, key);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Content-Type": "application/json",
};
const respond = (status: number, pending: boolean) => new Response(JSON.stringify({ pending }), { status, headers });

serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return respond(405, true);
  const token = request.headers.get("authorization")?.replace(/^Bearer /i, "");
  if (!token) return respond(401, true);
  const maintenance = token === key;
  if (!maintenance) {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) return respond(401, true);
  }

  try {
    if (maintenance) {
      const { error } = await admin.rpc("queue_shared_photo_orphans");
      if (error) throw error;
    }

    const { data, error } = await admin.from("shared_photo_cleanup")
      .select("path").is("removed_at", null).order("last_attempt_at", { nullsFirst: true }).order("queued_at").order("path").limit(51);
    if (error) throw error;
    let pending = data.length > 50;
    // A failed object can't starve the rest of the queue. Try each key independently.
    for (const { path } of data.slice(0, 50)) {
      const result = await admin.storage.from("shared-list-images").remove([path]);
      const attemptedAt = new Date().toISOString();
      if (result.error) {
        pending = true;
        await admin.from("shared_photo_cleanup").update({ last_attempt_at: attemptedAt }).eq("path", path);
        console.error("Shared photo removal failed", path, result.error);
        continue;
      }
      const updated = await admin.from("shared_photo_cleanup").update({ removed_at: attemptedAt }).eq("path", path);
      if (updated.error) {
        pending = true;
        console.error("Shared photo cleanup bookkeeping failed", path, updated.error);
      }
    }
    return respond(200, pending);
  } catch (error) {
    console.error("Shared photo cleanup failed", error);
    return respond(503, true);
  }
});
