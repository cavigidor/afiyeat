-- =====================================================================
-- Afiyeat Picks: official curated collections (CP11). PROPOSAL - not applied anywhere hosted.
--
-- Reuses what exists: an official collection IS an ordinary list (custom_lists + custom_list_items),
-- curated in the app by an admin with the normal list editor. This file only adds the editorial
-- designation next to it and the read paths:
--
--   official_collections   one row per official list: title, editorial description, preset, cover,
--                          city, order, draft/published. No grants to app roles at all - it can't be
--                          read or written directly. Written only by the admin functions below.
--   save_official_collection / set_official_collection_status / remove_official_collection
--                          admin only (public.user_roles 'admin', which nobody can grant themselves;
--                          never user metadata), and only for a list the admin owns. Designating a
--                          list makes it private, so it never also appears in community discovery
--                          under a person's name.
--   get_official_collections(preset) / get_official_collection(id)
--                          what the app reads: PUBLISHED collections only; a draft only to its own
--                          editorial owner (an admin who owns the list) - not to other admins (CP15).
--                          Items carry the name, the editorial note and the Apple Place ID - never a
--                          rating, status, visit/completion date, price or photos, and no owner.
--   my_official_list_ids()   (CP15) the caller's own lists that are official collections, so personal
--                          statistics can leave editorial work out reliably (owner-specific).
--   official_list_stays_private (CP15) trigger: an official list can't be made visible again through the
--                          ordinary list settings; remove the designation first.
--   official_collection_place_ids(ids)
--                          lets the apple-maps function resolve Apple details for items in published
--                          collections (apple_place_ids_visible is redefined to include it).
--
-- No content is created here: no accounts, lists or items. Publishing is the owner's later step.
-- Apply AFTER apple_maps_cache_access.sql (it redefines apple_place_ids_visible).
-- No transaction statements: the runner supplies the transaction. Safe to run twice.
-- Rollback: official_collections_rollback.sql.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.official_collections (
  list_id uuid PRIMARY KEY REFERENCES public.custom_lists(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 400),
  preset_key text NOT NULL CHECK (preset_key IN (
    'restaurants', 'coffee_shops', 'bars_nightlife', 'things_to_do', 'stores', 'travel',
    'movies', 'shows', 'books', 'coffee_beans', 'wines', 'beers', 'drinks', 'concerts')),
  city text CHECK (city IS NULL OR char_length(btrim(city)) BETWEEN 1 AND 60),
  cover text NOT NULL DEFAULT 'classic' CHECK (cover IN ('classic', 'sunrise', 'evening', 'garden', 'ink')),
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Supabase grants new tables to anon/authenticated by default: take that back. Only the definer
-- functions below (running as the owner) touch this table.
REVOKE ALL ON public.official_collections FROM PUBLIC, anon, authenticated;
ALTER TABLE public.official_collections ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.official_collections TO service_role;

CREATE INDEX IF NOT EXISTS official_collections_published_idx
  ON public.official_collections (preset_key, sort_order) WHERE status = 'published';

-- ---------------------------------------------------------------------
-- Admin: designate / edit, publish / unpublish, remove the designation
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_official_collection(
  p_list_id uuid, p_title text, p_description text, p_preset_key text,
  p_city text DEFAULT NULL, p_cover text DEFAULT 'classic', p_sort_order integer DEFAULT 0)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.custom_lists l WHERE l.id = p_list_id AND l.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_your_list' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.official_collections (list_id, title, description, preset_key, city, cover, sort_order, created_by)
  VALUES (p_list_id, btrim(p_title), btrim(p_description), p_preset_key, NULLIF(btrim(p_city), ''), COALESCE(p_cover, 'classic'), COALESCE(p_sort_order, 0), auth.uid())
  ON CONFLICT (list_id) DO UPDATE SET
    title = EXCLUDED.title, description = EXCLUDED.description, preset_key = EXCLUDED.preset_key,
    city = EXCLUDED.city, cover = EXCLUDED.cover, sort_order = EXCLUDED.sort_order, updated_at = now();
  -- The editorial list is shown only as "Afiyeat Picks", never as the admin's own public list.
  UPDATE public.custom_lists SET visibility = 'private' WHERE id = p_list_id AND visibility <> 'private';
END;
$$;

CREATE OR REPLACE FUNCTION public.set_official_collection_status(p_list_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.official_collections oc JOIN public.custom_lists l ON l.id = oc.list_id
    WHERE oc.list_id = p_list_id AND l.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_status = 'published' AND NOT EXISTS (SELECT 1 FROM public.custom_list_items i
          JOIN public.custom_lists owner_list ON owner_list.id = i.list_id AND owner_list.user_id = i.user_id
          WHERE NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id) AND i.list_id = p_list_id) THEN
    RAISE EXCEPTION 'empty_collection' USING ERRCODE = '22023';
  END IF;
  UPDATE public.official_collections
     SET status = p_status,
         published_at = CASE WHEN p_status = 'published' THEN COALESCE(published_at, now()) ELSE NULL END,
         updated_at = now()
   WHERE list_id = p_list_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_official_collection(p_list_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.official_collections oc
   USING public.custom_lists l
   WHERE oc.list_id = p_list_id AND l.id = oc.list_id AND l.user_id = auth.uid();
END;
$$;

-- ---------------------------------------------------------------------
-- Readers
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_official_collections(p_preset text DEFAULT NULL)
RETURNS TABLE (
  list_id uuid, title text, description text, preset_key text, city text, cover text,
  item_count integer, status text, sort_order integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT oc.list_id, oc.title, oc.description, oc.preset_key, oc.city, oc.cover,
         (SELECT count(*)::integer FROM public.custom_list_items i
          JOIN public.custom_lists owner_list ON owner_list.id = i.list_id AND owner_list.user_id = i.user_id
          WHERE NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id) AND i.list_id = oc.list_id),
         oc.status, oc.sort_order
    FROM public.official_collections oc
   WHERE auth.uid() IS NOT NULL
     AND (p_preset IS NULL OR oc.preset_key = p_preset)
     AND (oc.status = 'published'
          -- CP15: a draft only to its editorial owner (the admin who owns the list), while still an admin.
          OR (public.has_role('admin')
              AND EXISTS (SELECT 1 FROM public.custom_lists l WHERE l.id = oc.list_id AND l.user_id = auth.uid())))
   ORDER BY oc.sort_order, oc.published_at DESC NULLS LAST, oc.title;
$$;

CREATE OR REPLACE FUNCTION public.get_official_collection(p_list_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'list_id', oc.list_id, 'title', oc.title, 'description', oc.description,
    'preset_key', oc.preset_key, 'city', oc.city, 'cover', oc.cover, 'status', oc.status,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id,
        'name', i.name,
        -- The editorial note, written for the collection.
        'note', NULLIF(btrim(i.notes), ''),
        'apple_place_id', i.apple_place_id,
        -- Only a location the editor typed (no Apple ID): Apple details are looked up when shown.
        'address', CASE WHEN i.apple_place_id IS NULL THEN i.address END,
        'latitude', CASE WHEN i.apple_place_id IS NULL THEN i.latitude END,
        'longitude', CASE WHEN i.apple_place_id IS NULL THEN i.longitude END
      ) ORDER BY i.created_at, i.id)
      FROM public.custom_list_items i
          JOIN public.custom_lists owner_list ON owner_list.id = i.list_id AND owner_list.user_id = i.user_id
          WHERE NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id) AND i.list_id = oc.list_id), '[]'::jsonb)
  )
  FROM public.official_collections oc
  WHERE oc.list_id = p_list_id
    AND auth.uid() IS NOT NULL
    AND (oc.status = 'published'
          -- CP15: a draft only to its editorial owner (the admin who owns the list), while still an admin.
          OR (public.has_role('admin')
              AND EXISTS (SELECT 1 FROM public.custom_lists l WHERE l.id = oc.list_id AND l.user_id = auth.uid())));
$$;

CREATE OR REPLACE FUNCTION public.official_collection_place_ids(p_ids text[])
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT i.apple_place_id
    FROM public.official_collections oc
    JOIN public.custom_lists l ON l.id = oc.list_id
    JOIN public.custom_list_items i ON i.list_id = oc.list_id AND i.user_id = l.user_id
     AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)
   WHERE auth.uid() IS NOT NULL AND oc.status = 'published'
     AND i.apple_place_id = ANY (p_ids) AND cardinality(p_ids) <= 200;
$$;

REVOKE ALL ON FUNCTION public.save_official_collection(uuid, text, text, text, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_official_collection_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_official_collection(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_official_collections(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_official_collection(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.official_collection_place_ids(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_official_collection(uuid, text, text, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_official_collection_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_official_collection(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_official_collections(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_official_collection(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.official_collection_place_ids(text[]) TO authenticated;

-- ---------------------------------------------------------------------
-- CP15: the caller's own official lists (for leaving editorial work out of personal statistics)
-- ---------------------------------------------------------------------
-- Owner-specific and independent of the admin role: a curator whose role is removed still has
-- editorial lists, and they still aren't personal experiences.
CREATE OR REPLACE FUNCTION public.my_official_list_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT oc.list_id
    FROM public.official_collections oc
    JOIN public.custom_lists l ON l.id = oc.list_id
   WHERE auth.uid() IS NOT NULL AND l.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_official_list_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_official_list_ids() TO authenticated;

-- ---------------------------------------------------------------------
-- CP15: an official list stays private
-- ---------------------------------------------------------------------
-- Designating makes the list private; this keeps it so. Changing its visibility through the ordinary
-- list settings fails with a clear message until the designation is removed (remove_official_collection),
-- so the editorial list can never re-appear as the curator's personal community list. Other edits
-- (name, items, notes) are unaffected.
CREATE OR REPLACE FUNCTION public.official_list_stays_private()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.visibility IS DISTINCT FROM 'private'
     AND EXISTS (SELECT 1 FROM public.official_collections oc WHERE oc.list_id = NEW.id) THEN
    RAISE EXCEPTION 'This list is an Afiyeat Picks collection and stays private. Remove the official designation first.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.official_list_stays_private() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS official_list_stays_private ON public.custom_lists;
CREATE TRIGGER official_list_stays_private
  BEFORE UPDATE OF visibility ON public.custom_lists
  FOR EACH ROW EXECUTE FUNCTION public.official_list_stays_private();

-- ---------------------------------------------------------------------
-- apple_place_ids_visible (CP15) + places in published official collections
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apple_place_ids_visible(p_ids text[])
RETURNS TABLE (apple_place_id text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT x.apple_place_id FROM (
    SELECT r.apple_place_id FROM public.restaurants r WHERE r.apple_place_id = ANY (p_ids)
    UNION ALL
    SELECT i.apple_place_id FROM public.custom_list_items i WHERE i.apple_place_id = ANY (p_ids)
    UNION ALL
    SELECT s.apple_place_id FROM public.shared_list_items s WHERE s.apple_place_id = ANY (p_ids)
    UNION ALL
    SELECT d.apple_place_id FROM public.get_discovery_places('all') d WHERE d.apple_place_id = ANY (p_ids)
    UNION ALL
    -- CP11: items in published Afiyeat Picks collections.
    SELECT o.id FROM public.official_collection_place_ids(p_ids) AS o(id)
  ) x
  WHERE x.apple_place_id IS NOT NULL AND cardinality(p_ids) <= 200;
$$;
REVOKE ALL ON FUNCTION public.apple_place_ids_visible(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apple_place_ids_visible(text[]) TO authenticated, service_role;
