-- =====================================================================
-- Rollback of guest_browsing_rate_limit.sql (9d.1).
-- Restores the six public guest_* entry points exactly as guest_browsing.sql (9d) defines them
-- (STABLE, no gate), then removes the gate function and its two private tables.
-- Guest browsing keeps working, without request limits or the pause switch.
-- No data outside afiyeat_guest.request_limits / request_counts is touched (both hold only
-- settings and short-lived hashed counters). No transaction statements. Safe to run twice.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.guest_collections(p_preset text DEFAULT NULL, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE (list_id uuid, title text, description text, preset_key text, city text, cover text, item_count integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT * FROM afiyeat_guest.collections_impl(p_preset, p_limit, p_offset); $$;

CREATE OR REPLACE FUNCTION public.guest_collection_presets()
RETURNS TABLE (preset_key text, collection_count integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT * FROM afiyeat_guest.collection_presets_impl(); $$;

CREATE OR REPLACE FUNCTION public.guest_collection(p_list_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.collection_impl(p_list_id, p_limit, p_offset); $$;

CREATE OR REPLACE FUNCTION public.guest_search_profiles(p_query text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE (user_id uuid, username text, display_name text, avatar_emoji text, avatar_color text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT * FROM afiyeat_guest.search_profiles_impl(p_query, p_limit, p_offset); $$;

CREATE OR REPLACE FUNCTION public.guest_profile(p_user_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.profile_impl(p_user_id, p_limit, p_offset); $$;

CREATE OR REPLACE FUNCTION public.guest_list(p_user_id uuid, p_list_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.list_impl(p_user_id, p_list_id, p_limit, p_offset); $$;

REVOKE ALL ON FUNCTION public.guest_collections(text, integer, integer),
                       public.guest_collection_presets(),
                       public.guest_collection(uuid, integer, integer),
                       public.guest_search_profiles(text, integer, integer),
                       public.guest_profile(uuid, integer, integer),
                       public.guest_list(uuid, uuid, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_collections(text, integer, integer),
                          public.guest_collection_presets(),
                          public.guest_collection(uuid, integer, integer),
                          public.guest_search_profiles(text, integer, integer),
                          public.guest_profile(uuid, integer, integer),
                          public.guest_list(uuid, uuid, integer, integer)
  TO anon, authenticated;

DROP FUNCTION IF EXISTS afiyeat_guest.take_guest_request();
DROP TABLE IF EXISTS afiyeat_guest.request_counts;
DROP TABLE IF EXISTS afiyeat_guest.request_limits;
