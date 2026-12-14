-- =====================================================================
-- CP17 guest browsing - READ-ONLY checks right after applying db/proposals/guest_browsing.sql.
-- Everything reads; the transaction is READ ONLY and rolled back. Aggregates and catalog facts only.
-- =====================================================================

BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

-- P1. Objects. Expected: schema present, 11 public functions, 3 columns.
SELECT to_regnamespace('afiyeat_guest') IS NOT NULL AS guest_schema,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname IN ('guest_collections', 'guest_collection_presets', 'guest_collection', 'guest_search_profiles', 'guest_profile', 'guest_list',
           'my_guest_visibility', 'set_my_guest_profile_visibility', 'set_my_guest_list_visibility',
           'set_official_collection_guest_visibility', 'official_collection_guest_visibility')) AS public_functions,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'official_collections' AND column_name LIKE 'guest\_%') AS guest_columns;

-- P2. Nobody but the owner role can touch the settings tables. Expected: all false.
SELECT c.relname,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_select, has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_select,
       has_table_privilege('anon', c.oid, 'INSERT') AS anon_insert, has_table_privilege('authenticated', c.oid, 'INSERT') AS auth_insert
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'afiyeat_guest' AND c.relkind = 'r' ORDER BY 1;

-- P3. Signed-out callers can run exactly six public readers (and their six implementations).
--     Expected: guest_collection, guest_collection_presets, guest_collections, guest_list, guest_profile,
--     guest_search_profiles (+ the matching *_impl in afiyeat_guest).
SELECT n.nspname || '.' || p.proname AS function, p.prosecdef AS definer, p.proconfig AS config
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE (n.nspname = 'afiyeat_guest' OR p.proname LIKE 'guest\_%' OR p.proname LIKE '%guest%visibility')
   AND has_function_privilege('anon', p.oid, 'EXECUTE')
 ORDER BY 1;

-- P4. Everything starts off. Expected: 0, 0, 0.
SELECT (SELECT count(*) FROM afiyeat_guest.profile_settings WHERE allow_guests) AS profiles_open,
       (SELECT count(*) FROM afiyeat_guest.list_settings WHERE allow_guests)    AS lists_open,
       (SELECT count(*) FROM public.official_collections WHERE guest_visible)   AS collections_approved;

-- P5. As a signed-out caller. Expected: 0 rows / null.
SET LOCAL ROLE anon;
SELECT count(*) AS guest_collections FROM public.guest_collections();
SELECT public.guest_profile('00000000-0000-0000-0000-000000000000') AS guest_profile;
RESET ROLE;

-- P6. Shared links now follow the guest switches (CP17.1). Expected: definer = true, config contains
--     search_path="", and the body calls afiyeat_guest.list_eligible.
SELECT p.prosecdef AS definer, p.proconfig AS config,
       position('afiyeat_guest.list_eligible' IN p.prosrc) > 0 AS uses_guest_rules
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'get_shared_preview';

ROLLBACK;
