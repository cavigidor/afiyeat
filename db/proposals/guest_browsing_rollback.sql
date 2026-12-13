-- =====================================================================
-- Rollback of guest_browsing.sql (CP17). Removes guest browsing completely:
-- the public.guest_* entry points, the owner/admin setting functions, the afiyeat_guest schema
-- (with every owner's guest switches) and the official_collections approval columns.
--
-- Guests lose access on the next request. Owners' switches are deleted, so applying
-- guest_browsing.sql again starts everyone at "off" (the safe default).
-- Nothing else changes: lists, profiles, collections and their contents are untouched.
-- No transaction statements: the runner supplies the transaction. Safe to run twice.
-- =====================================================================

DROP FUNCTION IF EXISTS public.guest_collections(text, integer, integer);
DROP FUNCTION IF EXISTS public.guest_collection(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.guest_search_profiles(text, integer, integer);
DROP FUNCTION IF EXISTS public.guest_profile(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.guest_list(uuid, uuid, integer, integer);
DROP FUNCTION IF EXISTS public.my_guest_visibility();
DROP FUNCTION IF EXISTS public.set_my_guest_profile_visibility(boolean);
DROP FUNCTION IF EXISTS public.set_my_guest_list_visibility(uuid, boolean);
DROP FUNCTION IF EXISTS public.set_official_collection_guest_visibility(uuid, boolean);
DROP FUNCTION IF EXISTS public.official_collection_guest_visibility(uuid);

DROP SCHEMA IF EXISTS afiyeat_guest CASCADE;

DROP INDEX IF EXISTS public.official_collections_guest_idx;
DO $cols$
BEGIN
  IF to_regclass('public.official_collections') IS NOT NULL THEN
    ALTER TABLE public.official_collections
      DROP COLUMN IF EXISTS guest_visible,
      DROP COLUMN IF EXISTS guest_approved_at,
      DROP COLUMN IF EXISTS guest_approved_by;
  END IF;
END
$cols$;
