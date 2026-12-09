-- =====================================================================
-- Apple Maps cache access (CP10). PROPOSAL - not applied anywhere hosted.
--
-- Apple Developer Program License Agreement, Attachment 6 (as checked by
-- the PM): Place IDs may be stored; other Apple map data only temporarily
-- and to the extent needed. This file:
--   1. Removes direct reads of public.place_cache by signed-out AND
--      signed-in API callers, so Apple-derived details can't be read in
--      bulk. Details now come only through the apple-maps Edge Function's
--      `resolve` (signed-in, limited to places the caller can see) and the
--      existing SECURITY DEFINER previews/explore functions, which are
--      unaffected (they run as the table owner).
--   2. Adds apple_place_ids_visible(ids): which of the given Apple Place IDs
--      the caller can see in the app - on a saved record they can read, or
--      on their Explore map. SECURITY INVOKER, so row-level security and
--      Explore's own rules decide; it reveals nothing the caller couldn't
--      already see. The Edge Function calls it with the caller's own session
--      and, from CP15, looks nothing up if it fails (fail closed) - so apply
--      this file BEFORE deploying that function version.
--
-- No row is deleted. The release apple-maps function writes no new cache
-- rows (APPLE_PLACE_CACHE_HOURS defaults to 0); rows already cached keep
-- their old expiry (at most 7 days) and are purged by the existing daily
-- job. Earlier cleanup is a separate, approved step
-- (docs/release/cp15/APPLE_MAPS_RETENTION_PLAN.md).
-- No transaction statements: the runner supplies the transaction.
-- Safe to run twice. Rollback: apple_maps_cache_access_rollback.sql.
-- =====================================================================

REVOKE SELECT ON public.place_cache FROM anon, authenticated;

-- The deprecated apple_place_cache (drizzle 0002; production per main's
-- journal) has no expiry and is readable by every signed-in account. It is
-- unused since 0003. Close access only; its rows are left for a separately
-- approved cleanup (see docs/release/cp10/APPLE_MAPS_GATE.md).
DO $$
BEGIN
  IF to_regclass('public.apple_place_cache') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.apple_place_cache FROM anon, authenticated';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.apple_place_ids_visible(p_ids text[])
RETURNS TABLE (apple_place_id text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT x.apple_place_id FROM (
    -- Saved records the caller can read (row-level security decides).
    SELECT r.apple_place_id FROM public.restaurants r WHERE r.apple_place_id = ANY (p_ids)
    UNION ALL
    SELECT i.apple_place_id FROM public.custom_list_items i WHERE i.apple_place_id = ANY (p_ids)
    UNION ALL
    SELECT s.apple_place_id FROM public.shared_list_items s WHERE s.apple_place_id = ANY (p_ids)
    UNION ALL
    -- Places the caller's Explore shows (CP15): community visits are shown
    -- without saying whose they are, so they aren't readable rows, but their
    -- pins and ratings are on the caller's Explore map. Same rules as Explore:
    -- signed in, blocks and moderation applied.
    SELECT d.apple_place_id FROM public.get_discovery_places('all') d WHERE d.apple_place_id = ANY (p_ids)
  ) x
  WHERE x.apple_place_id IS NOT NULL AND cardinality(p_ids) <= 200;
$$;

REVOKE ALL ON FUNCTION public.apple_place_ids_visible(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apple_place_ids_visible(text[]) TO authenticated, service_role;
