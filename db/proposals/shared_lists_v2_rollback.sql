-- Rollback for shared_lists_v2.sql — ONLY before members have used the new features.
-- It removes the new statuses, categories, photo records and customization columns. Afterwards, fix
-- forward instead: this would discard custom statuses, categories and shared photo records.
-- Never touches: shared lists, items, their ids, membership, comments, ratings, prices, notes,
-- locations, visit dates or the legacy `status` column (which stayed in step throughout).
-- Storage objects in 'shared-list-images' are NOT deleted here (list them first, decide separately).

DROP POLICY IF EXISTS "Shared list members read shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Shared list members upload shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Shared list members remove shared photos" ON storage.objects;
DROP FUNCTION IF EXISTS public.shared_list_image_allowed(text, boolean);

DROP TRIGGER IF EXISTS shared_list_items_sync ON public.shared_list_items;
DROP TRIGGER IF EXISTS shared_lists_keep_members ON public.shared_lists;
DROP TRIGGER IF EXISTS shared_lists_seed_statuses ON public.shared_lists;
DROP TABLE IF EXISTS public.shared_list_item_images;

ALTER TABLE public.shared_list_items DROP COLUMN IF EXISTS status_id, DROP COLUMN IF EXISTS type_ids;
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
