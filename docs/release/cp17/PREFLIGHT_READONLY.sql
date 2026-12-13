-- =====================================================================
-- CP17 guest browsing - READ-ONLY preflight additions (section 16).
-- Run after docs/release/cp15/PREFLIGHT_READONLY.sql (sections 1-15), in the Supabase SQL editor or psql
-- as the project owner. Everything reads; the transaction is READ ONLY and rolled back.
-- Prints no emails, ids, names or settings - aggregate counts and catalog facts only.
-- =====================================================================

BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

-- 16a. Prerequisites: every object guest_browsing.sql relies on. Expected: all true.
--      (official_collections comes from step 9b; apply that first.)
SELECT to_regclass('public.official_collections') IS NOT NULL                       AS official_collections,
       to_regprocedure('public.has_role(text)') IS NOT NULL                         AS has_role,
       to_regprocedure('public.is_blocked_pair(uuid,uuid)') IS NOT NULL             AS is_blocked_pair,
       to_regprocedure('public.is_moderation_hidden(text,uuid,uuid)') IS NOT NULL   AS is_moderation_hidden,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'custom_lists' AND column_name = 'visibility') AS list_visibility,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_private')    AS profile_private,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_emoji')  AS avatar_emoji;

-- 16b. Not applied yet. Expected: schema null, 0 functions, 0 columns (anything else: compare with the
--      repository file before re-running - it is replay-safe, but a different version must not be mixed in).
SELECT to_regnamespace('afiyeat_guest') AS guest_schema,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname IN ('guest_collections', 'guest_collection', 'guest_search_profiles', 'guest_profile', 'guest_list',
           'my_guest_visibility', 'set_my_guest_profile_visibility', 'set_my_guest_list_visibility',
           'set_official_collection_guest_visibility', 'official_collection_guest_visibility')) AS guest_functions,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'official_collections' AND column_name LIKE 'guest\_%') AS guest_columns;

-- 16c. Which schemas the Data API exposes. Expected: afiyeat_guest is NOT among them (normally
--      "public, graphql_public"; the dashboard's API settings show the same list). If pgrst.db_schemas is
--      not set on the role, the dashboard setting applies - check it there.
SELECT r.rolname, c AS setting
  FROM pg_roles r, unnest(COALESCE(r.rolconfig, ARRAY[]::text[])) c
 WHERE r.rolname = 'authenticator' AND c LIKE 'pgrst.%';

-- 16d. What signed-out callers can read directly today (baseline; the proposal changes none of it).
SELECT t.relname AS table_name,
       has_table_privilege('anon', t.oid, 'SELECT') AS anon_select_grant,
       t.relrowsecurity AS row_security
  FROM pg_class t JOIN pg_namespace n ON n.oid = t.relnamespace
 WHERE n.nspname = 'public' AND t.relname IN ('profiles', 'custom_lists', 'custom_list_items', 'custom_list_types', 'follows', 'blocked_users', 'official_collections')
 ORDER BY 1;

-- 16e. Signed-out policies on those tables (a policy for anon/public that allows SELECT would matter).
SELECT tablename, policyname, roles::text, cmd
  FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('profiles', 'custom_lists', 'custom_list_items', 'custom_list_types')
   AND (roles::text LIKE '%anon%' OR roles::text LIKE '%public%')
 ORDER BY 1, 2;

-- 16f. Scale (aggregate only): nothing becomes visible by default, this is just context.
SELECT (SELECT count(*) FROM public.profiles WHERE NOT COALESCE(is_private, false)) AS public_profiles,
       (SELECT count(*) FROM public.profiles WHERE is_private)                       AS private_profiles,
       (SELECT count(*) FROM public.custom_lists WHERE visibility = 'profile')       AS lists_on_profiles,
       (SELECT count(*) FROM public.custom_lists WHERE visibility = 'anonymous')     AS anonymous_lists,
       (SELECT count(*) FROM public.official_collections WHERE status = 'published') AS published_collections;

-- 16g. The signed-out share-preview reader that predates CP17 (unchanged by it; for the record).
--      Expected: get_shared_preview executable by anon = true (existing behaviour, see the CP17 report).
SELECT p.oid::regprocedure AS function, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_run
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'get_shared_preview';

ROLLBACK;
