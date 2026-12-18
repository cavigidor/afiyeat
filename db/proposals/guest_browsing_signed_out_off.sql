-- =====================================================================
-- Emergency hard switch: signed-out visitors can no longer call the six guest_* functions.
-- Use when the 9d.1 pause switch is not enough (or 9d.1 is not applied):
--   soft pause (preferred, everyone, HTTP 503):
--     UPDATE afiyeat_guest.request_limits SET enabled = false, updated_at = now();
-- This file instead removes EXECUTE from anon only. Signed-in people keep guest_* access;
-- signed-out calls fail with permission denied (the app shows its "couldn't load" message).
-- No data changes. Reverse with guest_browsing_signed_out_on.sql. Safe to run twice.
-- =====================================================================
REVOKE EXECUTE ON FUNCTION
  public.guest_collections(text, integer, integer),
  public.guest_collection_presets(),
  public.guest_collection(uuid, integer, integer),
  public.guest_search_profiles(text, integer, integer),
  public.guest_profile(uuid, integer, integer),
  public.guest_list(uuid, uuid, integer, integer)
  FROM anon;
NOTIFY pgrst, 'reload schema';
