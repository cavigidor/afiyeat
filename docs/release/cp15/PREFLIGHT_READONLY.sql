-- =====================================================================
-- Afiyeat 1.1 (CP1-CP14, CP15 final RC) - the ONE consolidated READ-ONLY production preflight.
-- Supersedes docs/release/cp9/PREFLIGHT_READONLY.sql (sections 1-9 are that file, unchanged; 10-14 are new; 15 is CP15.1).
--
-- Run in the Supabase SQL editor (or psql) as the project owner. Every
-- statement reads; the whole file runs inside a READ ONLY transaction that
-- is rolled back at the end, so nothing can change even by mistake.
--
-- If any statement errors, the rest of the transaction is skipped: note the
-- section, comment that statement out, and run the file again.
-- It never prints secret values, device tokens, account credentials,
-- account emails or scheduler commands (only the function each job calls,
-- and whether the command contains anything secret-looking).
-- Paste the results back for review. Sections are numbered so results can
-- be referred to (e.g. "4c").
-- =====================================================================

BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

-- ---------------------------------------------------------------------
-- 1. Migration history
-- ---------------------------------------------------------------------
-- 1a. Which history tables exist
SELECT to_regclass('supabase_migrations.schema_migrations') AS supabase_history,
       to_regclass('drizzle.__drizzle_migrations')          AS drizzle_history;

-- 1b. Lovable/Drizzle record vs the repository (drizzle/migrations, SHA-256 of each file).
--     Expected: 12 rows, all applied = true. 0006-0011 are the Lists V2 migrations.
WITH repo(idx, tag, hash, created_at) AS (VALUES
    (0, '0000_explore_privacy_blocks_cleanup_otp_atomic_ai_scan_limit', 'c7d1a750d38b0f3d04da68c7025f4ef1980e792d409b116fbe6087e01b933834', 1791341084663),
    (1, '0001_referral_hardening_and_history', 'b92e0f69b19d17e272a74996cb459e7fe64057da7842f3ea3ff8e0349c604ac3', 1791341570724),
    (2, '0002_apple_places_integration', 'f9e16fda396a856a6af6c1df015a2de4440ac1fa102b672e2eec95355f178436', 1791423753545),
    (3, '0003_apple_places_reconcile', 'a2a5dc3d3dae6889559bf32222a1ec99f34f45d89a7ba96a61e46c9b2aef065e', 1791425330760),
    (4, '0004_apple_explore_and_share_previews', '70448541130b0bc74c329d92e4911b3152cd576c7dce714c9c7af4181baff433', 1791426663655),
    (5, '0005_moderation_enforcement', '583115bfcad2b1591f7acb2c4ba9c286f13cd88ce32388934d2fbd5c82583d74', 1791429030848),
    (6, '0006_custom_list_items_owner_check', '3bb4872dff132ed4e2afee0bcfcb7f1864e93deffd1071312beb774b4acbf287', 1795218685209),
    (7, '0007_list_visibility_and_anonymous_discovery', '4e742ff829ca5eb5185fbb56f6467bace499f2f099a1299691d499b1441eee18', 1795219010263),
    (8, '0008_discovery_places', 'b8a8dea898ae333f1a08f1af332a4eb7ad2be3501662b4f0bfe9978e8aeaec4b', 1795221248608),
    (9, '0009_custom_list_images_owner_folder', 'cda4e14b6e69cd0b27c35da7a31136efeb92c61c74ad0ae9e60f4669bbb7ce16', 1795221362935),
    (10, '0010_photo_records_owner_check', '2ddd460bbdaf1e920e8a0fee22e676ba45ed392832bf7a8a2fee0e17f6fcb0a5', 1795221465942),
    (11, '0011_lists_v2_owner_fields', '09eb676778332157723f51e5088a106a21f5198164e8445178b628828cdcf8db', 1795320171917)
)
SELECT repo.idx, repo.tag, d.id IS NOT NULL AS applied, d.created_at = repo.created_at AS same_timestamp
FROM repo LEFT JOIN drizzle.__drizzle_migrations d ON d.hash = repo.hash
ORDER BY repo.idx;

-- 1c. Anything in the Drizzle record the repository doesn't know (expected: no rows).
WITH repo(hash) AS (VALUES
  ('c7d1a750d38b0f3d04da68c7025f4ef1980e792d409b116fbe6087e01b933834'),
  ('b92e0f69b19d17e272a74996cb459e7fe64057da7842f3ea3ff8e0349c604ac3'),
  ('f9e16fda396a856a6af6c1df015a2de4440ac1fa102b672e2eec95355f178436'),
  ('a2a5dc3d3dae6889559bf32222a1ec99f34f45d89a7ba96a61e46c9b2aef065e'),
  ('70448541130b0bc74c329d92e4911b3152cd576c7dce714c9c7af4181baff433'),
  ('583115bfcad2b1591f7acb2c4ba9c286f13cd88ce32388934d2fbd5c82583d74'),
  ('3bb4872dff132ed4e2afee0bcfcb7f1864e93deffd1071312beb774b4acbf287'),
  ('4e742ff829ca5eb5185fbb56f6467bace499f2f099a1299691d499b1441eee18'),
  ('b8a8dea898ae333f1a08f1af332a4eb7ad2be3501662b4f0bfe9978e8aeaec4b'),
  ('cda4e14b6e69cd0b27c35da7a31136efeb92c61c74ad0ae9e60f4669bbb7ce16'),
  ('2ddd460bbdaf1e920e8a0fee22e676ba45ed392832bf7a8a2fee0e17f6fcb0a5'),
  ('09eb676778332157723f51e5088a106a21f5198164e8445178b628828cdcf8db')
)
SELECT d.id, d.created_at FROM drizzle.__drizzle_migrations d
WHERE d.hash NOT IN (SELECT hash FROM repo) ORDER BY d.id;

-- 1d. Supabase migration record (versions only), newest first.
SELECT version FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 40;

-- ---------------------------------------------------------------------
-- 2. Scheduler (pg_cron) - names, schedules, the function called; no commands
-- ---------------------------------------------------------------------
SELECT jobid, jobname, schedule, active,
       substring(command FROM '(?:public\.)?([a-z_]+)\s*\(') AS calls,
       command ~* '(secret|bearer|apikey|service_role|password|token)' AS command_contains_credentials
FROM cron.job ORDER BY jobname;

-- ---------------------------------------------------------------------
-- 3. Tables the release depends on (exists = true/false)
-- ---------------------------------------------------------------------
SELECT t AS table_name, to_regclass('public.' || t) IS NOT NULL AS exists
FROM unnest(ARRAY[
  'custom_list_owner_settings', 'custom_list_item_owner_values',          -- Lists V2 (expected: true)
  'place_cache', 'passport_stamps', 'news_items', 'user_roles', 'device_tokens',
  'notification_consents', 'notification_settings', 'daily_push_sent',     -- CP8 (expected: false)
  'feedback_submissions',                                                   -- CP7 (expected: false)
  'restaurant_owner_values',                                                -- CP9 (expected: false)
  'terms_acceptances', 'apple_account_events',                              -- CP10 (expected: false)
  'official_collections',                                                   -- CP11 (expected: false)
  'apple_place_cache'                                                       -- legacy (exists = still to be revoked)
]) AS t;

-- ---------------------------------------------------------------------
-- 4. Security evidence
-- ---------------------------------------------------------------------
-- 4a. Policies on the tables under review.
SELECT tablename, policyname, cmd, roles::text, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN (
  'custom_list_statuses', 'custom_list_types', 'custom_list_items', 'custom_lists',
  'restaurants', 'restaurant_images', 'custom_list_item_images', 'passport_stamps', 'news_items',
  'place_cache', 'custom_list_owner_settings', 'custom_list_item_owner_values', 'device_tokens',
  'shared_lists', 'shared_list_items', 'user_roles', 'content_reports')
ORDER BY tablename, cmd, policyname;

-- 4b. Table grants to the API roles.
SELECT table_name, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
GROUP BY table_name, grantee ORDER BY table_name, grantee;

-- 4c. Who can run the functions the policies and fixes rely on.
SELECT p.oid::regprocedure AS function, p.prosecdef AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_run,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_run,
       md5(p.prosrc) AS body_md5
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
  'is_moderator', 'has_role', 'is_blocked_pair', 'is_moderation_hidden', 'can_view_custom_list',
  'lv2_owns_list', 'claim_device_token', 'notify_user', 'get_shared_preview', 'has_activated',
  'send_good_morning_treat', 'send_daily_prompt', 'send_weekly_suggestions', 'send_weekly_digest', 'send_inactivity_reminders')
ORDER BY 1;

-- 4d. Statuses or categories attached to a list their creator doesn't own (CP9 fix 1). Counts only.
SELECT 'custom_list_statuses' AS table_name, count(*) AS rows_on_someone_elses_list
FROM public.custom_list_statuses s JOIN public.custom_lists l ON l.id = s.list_id WHERE s.user_id <> l.user_id
UNION ALL
SELECT 'custom_list_types', count(*)
FROM public.custom_list_types t JOIN public.custom_lists l ON l.id = t.list_id WHERE t.user_id <> l.user_id;

-- 4e. Photo records whose owner doesn't own the item (should be 0 since migration 0010). Counts only.
SELECT 'restaurant_images' AS table_name, count(*) AS mismatched
FROM public.restaurant_images i JOIN public.restaurants r ON r.id = i.restaurant_id WHERE i.user_id <> r.user_id
UNION ALL
SELECT 'custom_list_item_images', count(*)
FROM public.custom_list_item_images i JOIN public.custom_list_items it ON it.id = i.item_id WHERE i.user_id <> it.user_id;

-- 4f. Hidden list-item values that older apps could erase (CP9 keep_hidden_item_values). Counts only.
SELECT count(*) FILTER (WHERE NOT l.show_notes AND i.notes IS NOT NULL) AS hidden_notes,
       count(*) FILTER (WHERE NOT l.show_rating AND (i.rating IS NOT NULL OR i.rating_manual IS NOT NULL)) AS hidden_ratings,
       count(*) FILTER (WHERE NOT l.show_price AND (i.price_level IS NOT NULL OR i.price_manual IS NOT NULL)) AS hidden_prices,
       count(*) FILTER (WHERE NOT l.show_location AND (i.address IS NOT NULL OR i.apple_place_id IS NOT NULL)) AS hidden_locations
FROM public.custom_list_items i JOIN public.custom_lists l ON l.id = i.list_id;

-- 4g. Default privileges new tables get (explains the CP8/CP9 REVOKEs).
SELECT defaclrole::regrole AS owner, defaclnamespace::regnamespace AS schema, defaclobjtype, defaclacl::text
FROM pg_default_acl ORDER BY 1, 2, 3;

-- ---------------------------------------------------------------------
-- 5. Administrative roles (counts only; no account ids)
-- ---------------------------------------------------------------------
SELECT role, count(*) FROM public.user_roles GROUP BY role ORDER BY role;
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.user_roles'::regclass;

-- ---------------------------------------------------------------------
-- 6. Storage buckets and policies
-- ---------------------------------------------------------------------
SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets ORDER BY id;
SELECT policyname, cmd, roles::text, qual, with_check FROM pg_policies WHERE schemaname = 'storage' ORDER BY policyname;

-- ---------------------------------------------------------------------
-- 7. Notifications (counts only; never tokens)
-- ---------------------------------------------------------------------
SELECT platform, count(*) AS devices, count(DISTINCT user_id) AS accounts FROM public.device_tokens GROUP BY platform;
SELECT count(*) FILTER (WHERE timezone IS NULL) AS no_timezone,
       count(*) FILTER (WHERE timezone IS NOT NULL AND timezone NOT IN (SELECT name FROM pg_timezone_names)) AS unusable_timezone,
       count(*) AS profiles
FROM public.profiles;

-- ---------------------------------------------------------------------
-- 8. Secrets - names only, never values
-- ---------------------------------------------------------------------
SELECT name FROM private.secrets ORDER BY name;
-- If Vault is used, run separately (it errors when Vault isn't installed, which would stop this file):
--   SELECT name FROM vault.secrets ORDER BY name;
-- Edge Function secrets (APNS_*, INTERNAL_PUSH_SECRET, ADMIN_PUSH_SECRET, APPLE_MAPS_*, TICKETMASTER_API_KEY)
-- aren't visible to SQL: check their NAMES in Dashboard > Edge Functions > Secrets.

-- ---------------------------------------------------------------------
-- 9. Apple Maps cache retention
-- ---------------------------------------------------------------------
SELECT count(*) AS rows, count(*) FILTER (WHERE expires_at <= now()) AS expired_not_yet_purged,
       max(expires_at - fetched_at) AS longest_retention
FROM public.place_cache;

-- ---------------------------------------------------------------------
-- 10. CP15: which proposal objects already exist (each step in PRODUCTION_CHECKLIST.md is skipped if
--     its objects are already present and identical - never applied twice). true = present.
-- ---------------------------------------------------------------------
SELECT f AS function_name, to_regproc('public.' || f) IS NOT NULL AS exists
FROM unnest(ARRAY[
  'custom_list_items_keep_hidden_values',                  -- 3a
  'restaurant_owner_values_touch',                         -- 4
  'feedback_for_week',                                     -- 5a
  'send_daily_push_test', 'release_device_token',          -- 6a
  'social_sign_in_ready', 'social_account_discard_check',  -- 7a
  'handle_apple_account_event',                            -- 7b
  'jwt_session_is_live',                                   -- 7c
  'apple_place_ids_visible',                               -- 8
  'passport_referral_count',                               -- 9
  'get_official_collections', 'my_official_list_ids', 'official_list_stays_private' -- 9b (incl. CP15 additions)
]) AS f;
-- 3b redefines existing objects (is_blocked_pair, status/category policies): see 4a and 4c above.
-- Triggers added by the proposals (present = already applied).
SELECT tgname, tgrelid::regclass AS on_table FROM pg_trigger
 WHERE NOT tgisinternal AND tgname IN ('official_list_stays_private', 'feedback_submissions_before_insert')
 ORDER BY 1;

-- ---------------------------------------------------------------------
-- 11. CP15: API-reachable grants on the release's private tables (expected after the sequence:
--     no SELECT/INSERT/UPDATE/DELETE for anon; feedback INSERT-only for authenticated).
-- ---------------------------------------------------------------------
SELECT table_name, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
   AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
   AND table_name IN ('place_cache', 'apple_place_cache', 'feedback_submissions', 'official_collections',
                      'restaurant_owner_values', 'custom_list_item_owner_values', 'terms_acceptances', 'passport_stamps')
 GROUP BY 1, 2 ORDER BY 1, 2;

-- ---------------------------------------------------------------------
-- 12. CP15: Apple-derived data provenance (counts only; nothing is deleted - see
--     APPLE_MAPS_RETENTION_PLAN.md). "with apple id" rows have a permitted permanent Apple Place ID.
-- ---------------------------------------------------------------------
SELECT 'restaurants' AS source,
       count(*) FILTER (WHERE apple_place_id IS NOT NULL) AS with_apple_id,
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND address IS NOT NULL) AS apple_id_and_stored_address,
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND latitude IS NOT NULL) AS apple_id_and_stored_pin,
       count(*) FILTER (WHERE apple_place_id IS NULL AND address IS NOT NULL) AS typed_address_no_apple_id
  FROM public.restaurants
UNION ALL
SELECT 'custom_list_items', count(*) FILTER (WHERE apple_place_id IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND address IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND latitude IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NULL AND address IS NOT NULL)
  FROM public.custom_list_items
UNION ALL
SELECT 'shared_list_items', count(*) FILTER (WHERE apple_place_id IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND address IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NOT NULL AND latitude IS NOT NULL),
       count(*) FILTER (WHERE apple_place_id IS NULL AND address IS NOT NULL)
  FROM public.shared_list_items;

-- ---------------------------------------------------------------------
-- 13. CP15: statuses the shared vocabulary reads differently (counts only). Names that are now
--     "done" everywhere (Seen, Went) and wishlist-looking names that are NOT recognised.
-- ---------------------------------------------------------------------
SELECT lower(btrim(name)) AS status_name, count(*) AS lists_using_it
  FROM public.custom_list_statuses
 WHERE lower(btrim(name)) IN ('seen', 'went', 'someday', 'maybe', 'bucket list', 'wishlist', 'to see', 'to watch', 'to read', 'to visit', 'to try')
 GROUP BY 1 ORDER BY 2 DESC;

-- ---------------------------------------------------------------------
-- 14. CP15: accounts and lists the release touches (counts only)
-- ---------------------------------------------------------------------
SELECT (SELECT count(*) FROM auth.users) AS accounts,
       (SELECT count(*) FROM public.custom_lists) AS lists,
       (SELECT count(*) FROM public.custom_list_items) AS list_items,
       (SELECT count(*) FROM public.restaurants) AS my_restaurants_rows,
       (SELECT count(*) FROM public.custom_list_items) > 1000 AS any_table_over_1000_rows;
SELECT max(n) AS largest_single_list FROM (SELECT count(*) n FROM public.custom_list_items GROUP BY list_id) x;
-- Storage objects per bucket (counts and total size only; for the backup record in step 2).
SELECT bucket_id, count(*) AS objects, pg_size_pretty(sum(COALESCE((metadata->>'size')::bigint, 0))) AS total_size
  FROM storage.objects GROUP BY 1 ORDER BY 1;

-- ---------------------------------------------------------------------
-- 15. CP15.1: shared lists V2 (checklist 9c). Review catalog, grants and counts.
-- ---------------------------------------------------------------------
SELECT t AS object, to_regclass('public.' || t) IS NOT NULL AS exists
  FROM unnest(ARRAY['shared_list_statuses', 'shared_list_types', 'shared_list_item_images', 'shared_photo_cleanup', 'shared_photo_counts', 'shared_account_deletions', 'shared_list_conversions']) AS t;
SELECT column_name, table_name FROM information_schema.columns
 WHERE table_schema = 'public' AND ((table_name = 'shared_lists' AND column_name IN ('icon', 'color', 'show_location', 'show_price', 'show_rating', 'show_notes', 'show_photos'))
    OR (table_name = 'shared_list_items' AND column_name IN ('status_id', 'type_ids', 'edit_revision')))
 ORDER BY 2, 1;
SELECT f AS function_name, to_regproc('public.' || f) IS NOT NULL AS exists
  FROM unnest(ARRAY['shared_list_items_sync', 'shared_list_image_allowed', 'shared_status_legacy', 'shared_first_status', 'shared_photo_upload_allowed', 'prepare_shared_account_deletion', 'convert_personal_to_shared_list', 'queue_shared_photo_orphans']) AS f;
SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'shared-list-images';
SELECT policyname, permissive, cmd, roles FROM pg_policies
 WHERE schemaname = 'storage' AND tablename = 'objects'
   AND (qual ILIKE '%shared-list-images%' OR with_check ILIKE '%shared-list-images%') ORDER BY policyname;
SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name IN ('shared_list_item_images', 'shared_photo_cleanup', 'shared_photo_counts', 'shared_account_deletions', 'shared_list_conversions')
 ORDER BY table_name, grantee, privilege_type;
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema = 'storage' AND table_name = 'objects' AND column_name IN ('owner', 'owner_id');
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid = 'storage.objects'::regclass AND confrelid = 'auth.users'::regclass;
SELECT bucket_id, count(*) AS user_owned_objects FROM storage.objects
 WHERE COALESCE(owner_id, owner::text) IS NOT NULL GROUP BY bucket_id ORDER BY bucket_id;
-- What the backfill will map (legacy status -> To Go / Been There) and visit dates it must keep.
SELECT status, count(*) AS items, count(*) FILTER (WHERE visited_at IS NOT NULL) AS with_visit_date
  FROM public.shared_list_items GROUP BY 1 ORDER BY 1;
SELECT count(*) AS shared_lists,
       count(*) FILTER (WHERE user_a = user_b) AS same_member_twice,
       count(*) FILTER (WHERE char_length(name) > 60) AS names_over_60
  FROM public.shared_lists;
-- Items whose added_by isn't a member any more (kept as they are; counts only).
SELECT count(*) AS items_added_by_non_member FROM public.shared_list_items i JOIN public.shared_lists l ON l.id = i.list_id
 WHERE i.added_by NOT IN (l.user_a, l.user_b);

DO $cp15_1$
DECLARE
  v_missing bigint;
  v_bad_lists bigint;
  v_pending bigint;
BEGIN
  IF to_regclass('public.shared_list_statuses') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT count(*) FROM public.shared_list_items WHERE status_id IS NULL' INTO v_missing;
  EXECUTE $query$
    SELECT count(*) FROM public.shared_lists l
     WHERE NOT EXISTS (SELECT 1 FROM public.shared_list_statuses s WHERE s.list_id = l.id AND s.meaning = 'wish')
        OR NOT EXISTS (SELECT 1 FROM public.shared_list_statuses s WHERE s.list_id = l.id AND s.meaning = 'done')
  $query$ INTO v_bad_lists;
  IF to_regclass('public.shared_photo_cleanup') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.shared_photo_cleanup WHERE removed_at IS NULL' INTO v_pending;
  END IF;
  RAISE NOTICE 'CP15.1: unmapped items %, lists missing required meanings %, pending photo objects %',
    v_missing, v_bad_lists, v_pending;
END;
$cp15_1$;

ROLLBACK;
