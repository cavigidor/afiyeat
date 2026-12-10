-- =====================================================================
-- CP15.1 — Shared lists V2 (parity with personal Lists V2). PROPOSAL, not applied.
--
-- Additive and backward compatible. Nothing is dropped or renamed; every existing shared list, item,
-- id, membership, comment, rating, price, note, location and visit date is kept.
--
--   shared_lists          + icon, color, show_location/price/rating/notes/photos   (customization)
--   shared_list_statuses  new: per-list statuses. Each has a NAME (label, free to rename) and a separate
--                          MEANING (wish | done | other) that decides completion. Renaming never changes it.
--   shared_list_types     new: per-list categories (name, colour, icon, order)
--   shared_list_items     + status_id, type_ids. The legacy `status` ('to_go' | 'went_to') is KEPT and kept
--                          in step both ways (old builds and the website still read and write it):
--                            new client sets status_id  -> status := 'went_to' if done, else 'to_go'
--                            old client sets status     -> status_id moves to the first status with that
--                                                          meaning ONLY if the current one disagrees, so an
--                                                          old edit never collapses a custom status
--                            old client inserts (status only) -> status_id = first matching status
--                          Entering a "done" status stamps visited_at only when it's empty; it's never cleared.
--   shared_list_item_images new: private, member-only photos (max 5 per item, enforced on insert)
--   storage bucket shared-list-images: PRIVATE; objects at <list id>/<item id>/<file>; only the two
--                          members can read/upload/delete, and not photos of moderation-hidden items.
--
-- Safety added to existing tables:
--   * membership (user_a, user_b) can't be changed by an UPDATE (previously a member could swap the
--     other member out); added_by and list_id of an item can't be changed by editing.
--   * a status or category used by an item must belong to the item's own list.
--   * every list keeps at least one "wish" and one "done" status (old builds need both); deleting a
--     status moves its items to another status with the same meaning first.
--
-- Depends on: the repository migrations (shared_lists, shared_list_items, is_shared_list_member,
-- is_moderation_hidden). Independent of the other CP15 proposals; apply after them (checklist 9c).
-- Safe to run twice. Rollback: shared_lists_v2_rollback.sql (only before members have used the new
-- features; afterwards fix forward).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. List customization (all members see the same values)
-- ---------------------------------------------------------------------
ALTER TABLE public.shared_lists
  ADD COLUMN IF NOT EXISTS icon          text    NOT NULL DEFAULT '🍽️',
  ADD COLUMN IF NOT EXISTS color         text    NOT NULL DEFAULT '#E91E63',
  ADD COLUMN IF NOT EXISTS show_location boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_price    boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_rating   boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_notes    boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_photos   boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE public.shared_lists ADD CONSTRAINT shared_lists_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 100) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Membership is fixed for the life of the list (invite/delete model unchanged).
CREATE OR REPLACE FUNCTION public.shared_lists_keep_members()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.user_a IS DISTINCT FROM OLD.user_a OR NEW.user_b IS DISTINCT FROM OLD.user_b THEN
    RAISE EXCEPTION 'The members of a shared list can''t be changed.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS shared_lists_keep_members ON public.shared_lists;
CREATE TRIGGER shared_lists_keep_members
  BEFORE UPDATE OF user_a, user_b ON public.shared_lists
  FOR EACH ROW EXECUTE FUNCTION public.shared_lists_keep_members();
REVOKE ALL ON FUNCTION public.shared_lists_keep_members() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Statuses
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shared_list_statuses (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id    uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL DEFAULT auth.uid(),       -- who created it (either member may edit)
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  meaning    text NOT NULL DEFAULT 'wish' CHECK (meaning IN ('wish', 'done', 'other')),
  sort_order integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shared_list_statuses_list ON public.shared_list_statuses (list_id, sort_order);
ALTER TABLE public.shared_list_statuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_list_statuses FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_list_statuses TO authenticated;
GRANT ALL ON public.shared_list_statuses TO service_role;

DROP POLICY IF EXISTS "Members read shared statuses" ON public.shared_list_statuses;
CREATE POLICY "Members read shared statuses" ON public.shared_list_statuses FOR SELECT TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()));
DROP POLICY IF EXISTS "Members add shared statuses" ON public.shared_list_statuses;
CREATE POLICY "Members add shared statuses" ON public.shared_list_statuses FOR INSERT TO authenticated
  WITH CHECK (public.is_shared_list_member(list_id, auth.uid()) AND user_id = auth.uid());
DROP POLICY IF EXISTS "Members edit shared statuses" ON public.shared_list_statuses;
CREATE POLICY "Members edit shared statuses" ON public.shared_list_statuses FOR UPDATE TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()))
  WITH CHECK (public.is_shared_list_member(list_id, auth.uid()));
DROP POLICY IF EXISTS "Members delete shared statuses" ON public.shared_list_statuses;
CREATE POLICY "Members delete shared statuses" ON public.shared_list_statuses FOR DELETE TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()));

-- ---------------------------------------------------------------------
-- 3. Categories
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shared_list_types (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id    uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL DEFAULT auth.uid(),
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  color      text NOT NULL DEFAULT '#E91E63',
  icon       text,
  sort_order integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shared_list_types_list ON public.shared_list_types (list_id, sort_order);
ALTER TABLE public.shared_list_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_list_types FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_list_types TO authenticated;
GRANT ALL ON public.shared_list_types TO service_role;

DROP POLICY IF EXISTS "Members read shared categories" ON public.shared_list_types;
CREATE POLICY "Members read shared categories" ON public.shared_list_types FOR SELECT TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()));
DROP POLICY IF EXISTS "Members add shared categories" ON public.shared_list_types;
CREATE POLICY "Members add shared categories" ON public.shared_list_types FOR INSERT TO authenticated
  WITH CHECK (public.is_shared_list_member(list_id, auth.uid()) AND user_id = auth.uid());
DROP POLICY IF EXISTS "Members edit shared categories" ON public.shared_list_types;
CREATE POLICY "Members edit shared categories" ON public.shared_list_types FOR UPDATE TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()))
  WITH CHECK (public.is_shared_list_member(list_id, auth.uid()));
DROP POLICY IF EXISTS "Members delete shared categories" ON public.shared_list_types;
CREATE POLICY "Members delete shared categories" ON public.shared_list_types FOR DELETE TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()));

-- A category can't be moved to another list.
CREATE OR REPLACE FUNCTION public.shared_list_children_keep_list()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.list_id IS DISTINCT FROM OLD.list_id THEN
    RAISE EXCEPTION 'It can''t be moved to another list.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_children_keep_list() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_types_keep_list ON public.shared_list_types;
CREATE TRIGGER shared_list_types_keep_list BEFORE UPDATE OF list_id ON public.shared_list_types
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_children_keep_list();
DROP TRIGGER IF EXISTS shared_list_statuses_keep_list ON public.shared_list_statuses;
CREATE TRIGGER shared_list_statuses_keep_list BEFORE UPDATE OF list_id ON public.shared_list_statuses
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_children_keep_list();

-- Deleting a category takes it off its items (they stay, uncategorized if it was their only one).
CREATE OR REPLACE FUNCTION public.shared_list_types_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.shared_lists WHERE id = OLD.list_id) THEN
    UPDATE public.shared_list_items SET type_ids = array_remove(type_ids, OLD.id)
     WHERE list_id = OLD.list_id AND OLD.id = ANY (type_ids);
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_types_before_delete() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Items: status_id and type_ids, kept in step with the legacy status
-- ---------------------------------------------------------------------
ALTER TABLE public.shared_list_items
  ADD COLUMN IF NOT EXISTS status_id uuid REFERENCES public.shared_list_statuses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS type_ids  uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_shared_list_items_status ON public.shared_list_items (status_id);

-- The legacy value for a meaning: only "done" is 'went_to'.
CREATE OR REPLACE FUNCTION public.shared_status_legacy(p_meaning text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN p_meaning = 'done' THEN 'went_to' ELSE 'to_go' END $$;

-- First status of a list with a meaning (by order, then name).
CREATE OR REPLACE FUNCTION public.shared_first_status(p_list uuid, p_meaning text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.shared_list_statuses
   WHERE list_id = p_list AND meaning = p_meaning
   ORDER BY sort_order NULLS LAST, name, id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.shared_first_status(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shared_list_items_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meaning text;
  v_old_meaning text;
  v_status_list uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.added_by IS DISTINCT FROM OLD.added_by THEN
      RAISE EXCEPTION 'Who added an item can''t be changed.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.list_id IS DISTINCT FROM OLD.list_id THEN
      RAISE EXCEPTION 'An item can''t be moved to another shared list.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.status IS NULL OR NEW.status NOT IN ('to_go', 'went_to') THEN
    NEW.status := 'to_go';
  END IF;

  -- Categories must be this list's own.
  IF NEW.type_ids IS NULL THEN NEW.type_ids := '{}'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.type_ids) t(id)
     WHERE NOT EXISTS (SELECT 1 FROM public.shared_list_types c WHERE c.id = t.id AND c.list_id = NEW.list_id)
  ) THEN
    RAISE EXCEPTION 'A category from another list can''t be used here.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status_id IS NOT NULL THEN
    SELECT list_id, meaning INTO v_status_list, v_meaning FROM public.shared_list_statuses WHERE id = NEW.status_id;
    IF v_status_list IS DISTINCT FROM NEW.list_id THEN
      RAISE EXCEPTION 'A status from another list can''t be used here.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status_id IS NULL THEN
      -- An older build: it only knows to_go / went_to.
      NEW.status_id := public.shared_first_status(NEW.list_id, CASE WHEN NEW.status = 'went_to' THEN 'done' ELSE 'wish' END);
      v_meaning := CASE WHEN NEW.status = 'went_to' THEN 'done' ELSE 'wish' END;
    ELSE
      NEW.status := public.shared_status_legacy(v_meaning);
    END IF;
    IF v_meaning = 'done' AND NEW.visited_at IS NULL THEN NEW.visited_at := now(); END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  SELECT meaning INTO v_old_meaning FROM public.shared_list_statuses WHERE id = OLD.status_id;
  IF NEW.status_id IS DISTINCT FROM OLD.status_id THEN
    -- A current build chose a status: the legacy column follows its meaning.
    IF NEW.status_id IS NULL THEN
      NEW.status_id := public.shared_first_status(NEW.list_id, CASE WHEN NEW.status = 'went_to' THEN 'done' ELSE 'wish' END);
      SELECT meaning INTO v_meaning FROM public.shared_list_statuses WHERE id = NEW.status_id;
    END IF;
    NEW.status := public.shared_status_legacy(COALESCE(v_meaning, 'wish'));
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    -- An older build changed to_go/went_to. Move only if the current status disagrees with it.
    IF public.shared_status_legacy(COALESCE(v_old_meaning, 'wish')) IS DISTINCT FROM NEW.status THEN
      NEW.status_id := public.shared_first_status(NEW.list_id, CASE WHEN NEW.status = 'went_to' THEN 'done' ELSE 'wish' END);
    END IF;
    SELECT meaning INTO v_meaning FROM public.shared_list_statuses WHERE id = NEW.status_id;
  ELSE
    v_meaning := v_old_meaning;
  END IF;

  -- Entering "done" records a visit date only if there isn't one; a date is never cleared.
  IF v_meaning = 'done' AND COALESCE(v_old_meaning, '') <> 'done' AND NEW.visited_at IS NULL THEN
    NEW.visited_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_items_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_items_sync ON public.shared_list_items;
CREATE TRIGGER shared_list_items_sync
  BEFORE INSERT OR UPDATE ON public.shared_list_items
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_items_sync();

DROP TRIGGER IF EXISTS shared_list_types_before_delete ON public.shared_list_types;
CREATE TRIGGER shared_list_types_before_delete BEFORE DELETE ON public.shared_list_types
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_types_before_delete();

-- A status's meaning changed on purpose: the legacy column of its items follows.
CREATE OR REPLACE FUNCTION public.shared_list_statuses_after_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.meaning IS DISTINCT FROM OLD.meaning THEN
    UPDATE public.shared_list_items
       SET status = public.shared_status_legacy(NEW.meaning)
     WHERE status_id = NEW.id AND status IS DISTINCT FROM public.shared_status_legacy(NEW.meaning);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_statuses_after_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_statuses_after_update ON public.shared_list_statuses;
CREATE TRIGGER shared_list_statuses_after_update AFTER UPDATE OF meaning ON public.shared_list_statuses
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_statuses_after_update();

-- Every list keeps at least one "wish" and one "done" status; a deleted status's items move to the
-- first other status with the same meaning (never left without one). Not applied when the whole list
-- is being deleted.
CREATE OR REPLACE FUNCTION public.shared_list_statuses_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shared_lists WHERE id = OLD.list_id) THEN
    RETURN COALESCE(NEW, OLD); -- the list itself is going
  END IF;
  IF OLD.meaning IN ('wish', 'done')
     AND (TG_OP = 'DELETE' OR NEW.meaning IS DISTINCT FROM OLD.meaning)
     AND NOT EXISTS (SELECT 1 FROM public.shared_list_statuses
                      WHERE list_id = OLD.list_id AND meaning = OLD.meaning AND id <> OLD.id) THEN
    RAISE EXCEPTION 'A shared list needs at least one "%" status.', CASE OLD.meaning WHEN 'wish' THEN 'want to' ELSE 'done' END
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT id INTO v_target FROM public.shared_list_statuses
     WHERE list_id = OLD.list_id AND id <> OLD.id
     ORDER BY (meaning = OLD.meaning) DESC, sort_order NULLS LAST, name, id
     LIMIT 1;
    UPDATE public.shared_list_items SET status_id = v_target WHERE status_id = OLD.id;
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_statuses_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_statuses_guard ON public.shared_list_statuses;
CREATE TRIGGER shared_list_statuses_guard BEFORE DELETE OR UPDATE OF meaning ON public.shared_list_statuses
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_statuses_guard();

-- New lists (from any build) start with To Go / Been There; a current build then renames or adds.
CREATE OR REPLACE FUNCTION public.shared_lists_seed_statuses()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.shared_list_statuses (list_id, user_id, name, meaning, sort_order)
  VALUES (NEW.id, NEW.user_a, 'To Go', 'wish', 0), (NEW.id, NEW.user_a, 'Been There', 'done', 1);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_lists_seed_statuses() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_lists_seed_statuses ON public.shared_lists;
CREATE TRIGGER shared_lists_seed_statuses AFTER INSERT ON public.shared_lists
  FOR EACH ROW EXECUTE FUNCTION public.shared_lists_seed_statuses();

-- Existing lists: the same two statuses, and every existing item placed by its legacy status.
INSERT INTO public.shared_list_statuses (list_id, user_id, name, meaning, sort_order)
SELECT l.id, l.user_a, s.name, s.meaning, s.ord
  FROM public.shared_lists l
 CROSS JOIN (VALUES ('To Go', 'wish', 0), ('Been There', 'done', 1)) AS s(name, meaning, ord)
 WHERE NOT EXISTS (SELECT 1 FROM public.shared_list_statuses x WHERE x.list_id = l.id);

UPDATE public.shared_list_items i
   SET status_id = public.shared_first_status(i.list_id, CASE WHEN i.status = 'went_to' THEN 'done' ELSE 'wish' END)
 WHERE i.status_id IS NULL;

-- ---------------------------------------------------------------------
-- 5. Private shared photos
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shared_list_item_images (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id    uuid NOT NULL REFERENCES public.shared_list_items(id) ON DELETE CASCADE,
  list_id    uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL DEFAULT auth.uid(),   -- who added the photo
  image_url  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shared_list_item_images_item ON public.shared_list_item_images (item_id);
ALTER TABLE public.shared_list_item_images ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_list_item_images FROM anon;
GRANT SELECT, INSERT, DELETE ON public.shared_list_item_images TO authenticated;
GRANT ALL ON public.shared_list_item_images TO service_role;

-- Visible to members, and only while the item itself is visible to them (moderation hiding applies:
-- the subquery runs under the caller's own row security on shared_list_items).
DROP POLICY IF EXISTS "Members see shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members see shared photos" ON public.shared_list_item_images FOR SELECT TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid())
         AND EXISTS (SELECT 1 FROM public.shared_list_items i WHERE i.id = item_id AND i.list_id = shared_list_item_images.list_id));
DROP POLICY IF EXISTS "Members add shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members add shared photos" ON public.shared_list_item_images FOR INSERT TO authenticated
  WITH CHECK (public.is_shared_list_member(list_id, auth.uid()) AND user_id = auth.uid()
              AND EXISTS (SELECT 1 FROM public.shared_list_items i WHERE i.id = item_id AND i.list_id = shared_list_item_images.list_id)
              AND image_url LIKE '%/shared-list-images/' || list_id::text || '/' || item_id::text || '/%');
DROP POLICY IF EXISTS "Members remove shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members remove shared photos" ON public.shared_list_item_images FOR DELETE TO authenticated
  USING (public.is_shared_list_member(list_id, auth.uid()));

-- At most five photos per item (the app's picker limit). Older photos are never removed by this.
CREATE OR REPLACE FUNCTION public.shared_list_item_images_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM public.shared_list_item_images WHERE item_id = NEW.item_id) >= 5 THEN
    RAISE EXCEPTION 'An item can have up to 5 photos.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_item_images_cap() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_item_images_cap ON public.shared_list_item_images;
CREATE TRIGGER shared_list_item_images_cap BEFORE INSERT ON public.shared_list_item_images
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_item_images_cap();

-- Storage: a private bucket; objects at <list id>/<item id>/<file>.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shared-list-images', 'shared-list-images', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
ON CONFLICT (id) DO UPDATE SET public = false;

-- May the caller use this object path? Members only; reading also requires the item to be visible
-- (not moderation-hidden for this viewer). Malformed paths are refused (never cast blindly).
CREATE OR REPLACE FUNCTION public.shared_list_image_allowed(p_name text, p_write boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parts text[] := string_to_array(p_name, '/');
  v_list uuid;
  v_item uuid;
  v_added_by uuid;
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF auth.uid() IS NULL OR array_length(v_parts, 1) <> 3
     OR v_parts[1] !~ v_uuid OR v_parts[2] !~ v_uuid THEN
    RETURN false;
  END IF;
  v_list := v_parts[1]::uuid;
  v_item := v_parts[2]::uuid;
  IF NOT public.is_shared_list_member(v_list, auth.uid()) THEN RETURN false; END IF;
  SELECT added_by INTO v_added_by FROM public.shared_list_items WHERE id = v_item AND list_id = v_list;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_write THEN RETURN true; END IF;
  RETURN auth.uid() = v_added_by OR NOT public.is_moderation_hidden('shared_list_item', v_item, v_added_by);
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_image_allowed(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shared_list_image_allowed(text, boolean) TO authenticated;

DROP POLICY IF EXISTS "Shared list members read shared photos" ON storage.objects;
CREATE POLICY "Shared list members read shared photos" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'shared-list-images' AND public.shared_list_image_allowed(name, false));
DROP POLICY IF EXISTS "Shared list members upload shared photos" ON storage.objects;
CREATE POLICY "Shared list members upload shared photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'shared-list-images' AND public.shared_list_image_allowed(name, true));
DROP POLICY IF EXISTS "Shared list members remove shared photos" ON storage.objects;
CREATE POLICY "Shared list members remove shared photos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'shared-list-images' AND public.shared_list_image_allowed(name, true));
