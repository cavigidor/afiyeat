-- Rollback for shared_lists_v2.sql — ONLY before members have used the new features.
-- Retain the self-only, unblocked membership check and restrictive block policy on legacy lists.
-- It removes the new statuses, categories, photo records and customization columns. Afterwards, fix
-- forward instead: this would discard custom statuses, categories and shared photo records.
-- Never touches: shared lists, items, their ids, membership, comments, ratings, prices, notes,
-- locations, visit dates or the legacy `status` column (which stayed in step throughout).
-- Storage objects in 'shared-list-images' are NOT deleted here (list them first, decide separately).

DROP FUNCTION IF EXISTS public.convert_personal_to_shared_list(uuid, uuid, text, jsonb, boolean);
DROP TABLE IF EXISTS public.shared_list_conversions;

DROP POLICY IF EXISTS "Shared list members read shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Shared list members upload shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Shared list members remove shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Guard shared photo reads" ON storage.objects;
DROP POLICY IF EXISTS "Guard shared photo uploads" ON storage.objects;
DROP POLICY IF EXISTS "Guard shared photo deletes" ON storage.objects;
DROP POLICY IF EXISTS "Guard shared photo updates" ON storage.objects;
DROP POLICY IF EXISTS "Guard anonymous shared photos" ON storage.objects;
DROP TRIGGER IF EXISTS queue_shared_item_objects ON public.shared_list_items;
DROP TRIGGER IF EXISTS shared_lists_require_active_members ON public.shared_lists;
DROP FUNCTION IF EXISTS public.shared_lists_require_active_members();
DROP FUNCTION IF EXISTS public.prepare_shared_account_deletion(uuid);
DROP FUNCTION IF EXISTS public.queue_shared_photo_orphans();
DROP TABLE IF EXISTS public.shared_account_deletions;

DROP TRIGGER IF EXISTS shared_list_items_sync ON public.shared_list_items;
DROP TRIGGER IF EXISTS shared_lists_keep_members ON public.shared_lists;
DROP TRIGGER IF EXISTS shared_lists_seed_statuses ON public.shared_lists;
DROP TABLE IF EXISTS public.shared_list_item_images;
DROP TABLE IF EXISTS public.shared_photo_counts;
DROP FUNCTION IF EXISTS public.shared_list_item_images_cap();
DROP FUNCTION IF EXISTS public.queue_shared_photo_deletion();
DROP FUNCTION IF EXISTS public.shared_photo_upload_allowed(text);
DROP FUNCTION IF EXISTS public.shared_list_image_allowed(text, boolean);
DROP TABLE IF EXISTS public.shared_photo_cleanup;
DROP FUNCTION IF EXISTS public.shared_photo_key(text);

ALTER TABLE public.shared_list_items DROP COLUMN IF EXISTS status_id, DROP COLUMN IF EXISTS type_ids, DROP COLUMN IF EXISTS edit_revision;
DROP TABLE IF EXISTS public.shared_list_statuses;
DROP TABLE IF EXISTS public.shared_list_types;

ALTER TABLE public.shared_lists
  DROP CONSTRAINT IF EXISTS shared_lists_name_length,
  DROP COLUMN IF EXISTS icon, DROP COLUMN IF EXISTS color,
  DROP COLUMN IF EXISTS show_location, DROP COLUMN IF EXISTS show_price, DROP COLUMN IF EXISTS show_rating,
  DROP COLUMN IF EXISTS show_notes, DROP COLUMN IF EXISTS show_photos;

DROP FUNCTION IF EXISTS public.shared_list_items_sync();
DROP FUNCTION IF EXISTS public.shared_list_statuses_after_update();
DROP FUNCTION IF EXISTS public.shared_list_statuses_guard();
DROP FUNCTION IF EXISTS public.shared_lists_seed_statuses();
DROP FUNCTION IF EXISTS public.shared_lists_keep_members();
DROP FUNCTION IF EXISTS public.shared_list_children_keep_list();
DROP FUNCTION IF EXISTS public.shared_list_types_before_delete();
DROP FUNCTION IF EXISTS public.shared_first_status(uuid, text);
DROP FUNCTION IF EXISTS public.shared_status_legacy(text);
-- The private bucket is left in place (empty or not); delete it in the dashboard only after checking.
