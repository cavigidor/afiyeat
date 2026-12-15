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
--                          An explicit item transition to "done" can stamp an empty visit date. Existing dates are preserved.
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

-- RLS needs this specific execute privilege even on new projects without
-- default grants. A caller may only check their own unblocked membership.
CREATE OR REPLACE FUNCTION public.is_shared_list_member(_list_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.shared_lists l
    WHERE l.id = _list_id AND _user_id = auth.uid()
      AND _user_id IN (l.user_a, l.user_b)
      AND NOT public.is_blocked_pair(l.user_a, l.user_b)
  )
$$;
REVOKE EXECUTE ON FUNCTION public.is_shared_list_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_shared_list_member(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "Blocked pairs cannot access shared lists" ON public.shared_lists;
CREATE POLICY "Blocked pairs cannot access shared lists" ON public.shared_lists
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.is_blocked_pair(user_a, user_b))
  WITH CHECK (NOT public.is_blocked_pair(user_a, user_b));

-- Membership is fixed for the life of the list (invite/delete model unchanged).
CREATE OR REPLACE FUNCTION public.shared_lists_keep_members()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_a IS DISTINCT FROM OLD.user_a OR NEW.user_b IS DISTINCT FROM OLD.user_b THEN
    RAISE EXCEPTION 'The members of a shared list can''t be changed.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS shared_lists_keep_members ON public.shared_lists;
CREATE TRIGGER shared_lists_keep_members
  BEFORE UPDATE OF id, user_a, user_b ON public.shared_lists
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
REVOKE ALL ON public.shared_list_statuses FROM PUBLIC, anon, authenticated;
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
REVOKE ALL ON public.shared_list_types FROM PUBLIC, anon, authenticated;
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
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.list_id IS DISTINCT FROM OLD.list_id THEN
    RAISE EXCEPTION 'It can''t be moved to another list.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_children_keep_list() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_types_keep_list ON public.shared_list_types;
CREATE TRIGGER shared_list_types_keep_list BEFORE UPDATE OF id, user_id, list_id ON public.shared_list_types
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_children_keep_list();
DROP TRIGGER IF EXISTS shared_list_statuses_keep_list ON public.shared_list_statuses;
CREATE TRIGGER shared_list_statuses_keep_list BEFORE UPDATE OF id, user_id, list_id ON public.shared_list_statuses
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_children_keep_list();

-- Deleting a category takes it off its items (they stay, uncategorized if it was their only one).
CREATE OR REPLACE FUNCTION public.shared_list_types_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.shared_lists SET updated_at = statement_timestamp() WHERE id = OLD.list_id;
  IF FOUND THEN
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
  ADD COLUMN IF NOT EXISTS edit_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS type_ids  uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_shared_list_items_status ON public.shared_list_items (status_id);

-- The legacy value for a meaning: only "done" is 'went_to'.
CREATE OR REPLACE FUNCTION public.shared_status_legacy(p_meaning text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN p_meaning = 'done' THEN 'went_to' ELSE 'to_go' END $$;

-- First status of a list with a meaning (by order, then name).
CREATE OR REPLACE FUNCTION public.shared_first_status(p_list uuid, p_meaning text)
RETURNS uuid
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.shared_list_statuses
   WHERE list_id = p_list AND meaning = p_meaning
   ORDER BY sort_order NULLS LAST, name, id
   LIMIT 1 FOR SHARE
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
  v_list public.shared_lists%ROWTYPE;
  v_requested_visit timestamptz := NEW.visited_at;
BEGIN
  -- Serialize reference changes with status/category removals for this list.
  SELECT * INTO v_list FROM public.shared_lists WHERE id = NEW.list_id FOR SHARE;
  IF TG_OP = 'UPDATE' THEN
    NEW.edit_revision := OLD.edit_revision + 1;
    IF NOT v_list.show_notes THEN NEW.notes := OLD.notes; END IF;
    IF NOT v_list.show_price THEN NEW.price_level := OLD.price_level; END IF;
    IF NOT v_list.show_rating THEN NEW.rating := OLD.rating; END IF;
    IF NOT v_list.show_location THEN
      NEW.address := OLD.address;
      NEW.latitude := OLD.latitude;
      NEW.longitude := OLD.longitude;
      NEW.apple_place_id := OLD.apple_place_id;
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.added_by IS DISTINCT FROM OLD.added_by THEN
      RAISE EXCEPTION 'Who added an item can''t be changed.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.list_id IS DISTINCT FROM OLD.list_id THEN
      RAISE EXCEPTION 'An item can''t be moved to another shared list.' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    NEW.edit_revision := 0;
  END IF;

  IF NEW.status IS NULL OR NEW.status NOT IN ('to_go', 'went_to') THEN
    NEW.status := 'to_go';
  END IF;

  -- Categories must be this list's own.
  IF NEW.type_ids IS NULL THEN NEW.type_ids := '{}'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.type_ids) t(id)
     WHERE NOT EXISTS (SELECT 1 FROM public.shared_list_types c WHERE c.id = t.id AND c.list_id = NEW.list_id FOR KEY SHARE)
  ) THEN
    RAISE EXCEPTION 'A category from another list can''t be used here.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status_id IS NOT NULL THEN
    SELECT list_id, meaning INTO v_status_list, v_meaning FROM public.shared_list_statuses WHERE id = NEW.status_id FOR SHARE;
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
    RETURN NEW;
  END IF;

  -- UPDATE
  -- Legacy status also tells us the meaning during backfill, when OLD.status_id is null.
  -- The status-configuration trigger changes the legacy projection without recording a visit.
  SELECT meaning INTO v_old_meaning FROM public.shared_list_statuses WHERE id = OLD.status_id;
  IF OLD.status_id IS NULL THEN
    v_old_meaning := CASE WHEN OLD.status = 'went_to' THEN 'done' ELSE 'wish' END;
  END IF;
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

  -- Legacy editor payloads sometimes send null or "now" on every save.
  NEW.visited_at := OLD.visited_at;
  IF v_meaning = 'done' AND v_old_meaning IS DISTINCT FROM 'done'
      AND OLD.visited_at IS NULL AND OLD.status_id IS NOT NULL THEN
    NEW.visited_at := COALESCE(v_requested_visit, statement_timestamp());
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
  IF TG_OP = 'UPDATE' AND NEW.meaning = OLD.meaning THEN RETURN NEW; END IF;
  -- Writing a parent version also makes concurrent changes fail safely at repeatable read.
  UPDATE public.shared_lists SET updated_at = statement_timestamp() WHERE id = OLD.list_id;
  IF NOT FOUND THEN RETURN COALESCE(NEW, OLD); END IF;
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
     ORDER BY (meaning = OLD.meaning) DESC, (meaning = 'wish') DESC, sort_order NULLS LAST, name, id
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
REVOKE ALL ON public.shared_list_item_images FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.shared_list_item_images TO authenticated;
GRANT ALL ON public.shared_list_item_images TO service_role;

-- Normalize the existing URL shape to its object key. New records can use bare keys.
CREATE OR REPLACE FUNCTION public.shared_photo_key(p_url text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT regexp_replace(p_url, '^https?://[^/?#]+/storage/v1/object/public/shared-list-images/', '')
$$;
REVOKE ALL ON FUNCTION public.shared_photo_key(text) FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS shared_list_image_object
  ON public.shared_list_item_images (public.shared_photo_key(image_url));

CREATE TABLE IF NOT EXISTS public.shared_photo_cleanup (
  path text PRIMARY KEY,
  list_id uuid NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shared_photo_cleanup_list ON public.shared_photo_cleanup (list_id, queued_at);
ALTER TABLE public.shared_photo_cleanup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_photo_cleanup FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.shared_photo_cleanup TO service_role;

-- Match Storage permissions to membership, blocks, moderation and field visibility.
-- A write locks the item through commit, so removal can discover every uploaded object.
CREATE OR REPLACE FUNCTION public.shared_list_image_allowed(p_name text, p_write boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_parts text[] := string_to_array(p_name, '/');
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_user uuid := auth.uid();
  v_list uuid;
  v_item uuid;
  v_added_by uuid;
  v_visible boolean;
BEGIN
  IF v_user IS NULL OR cardinality(v_parts) IS DISTINCT FROM 3
     OR v_parts[1] !~ v_uuid OR v_parts[2] !~ v_uuid
     OR v_parts[3] !~ '^[a-zA-Z0-9_-]{1,100}[.](jpg|jpeg|png|webp|heic|heif)$' THEN
    RETURN false;
  END IF;
  v_list := v_parts[1]::uuid;
  v_item := v_parts[2]::uuid;
  IF NOT EXISTS (
    SELECT 1 FROM public.shared_lists l
     WHERE l.id = v_list AND l.show_photos AND v_user IN (l.user_a, l.user_b)
       AND NOT public.is_blocked_pair(l.user_a, l.user_b)
  ) THEN RETURN false; END IF;

  IF p_write THEN
    SELECT added_by INTO v_added_by FROM public.shared_list_items
      WHERE id = v_item AND list_id = v_list FOR NO KEY UPDATE;
  ELSE
    SELECT added_by INTO v_added_by FROM public.shared_list_items WHERE id = v_item AND list_id = v_list;
  END IF;
  IF NOT FOUND THEN RETURN false; END IF;
  v_visible := v_user = v_added_by OR NOT public.is_moderation_hidden('shared_list_item', v_item, v_added_by);
  RETURN v_visible AND NOT EXISTS (SELECT 1 FROM public.shared_photo_cleanup WHERE path = p_name);
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_image_allowed(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shared_list_image_allowed(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shared_photo_key(text) TO authenticated;

DROP POLICY IF EXISTS "Members see shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members see shared photos" ON public.shared_list_item_images FOR SELECT TO authenticated
  USING (public.shared_list_image_allowed(public.shared_photo_key(image_url), false));
DROP POLICY IF EXISTS "Members add shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members add shared photos" ON public.shared_list_item_images FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND split_part(public.shared_photo_key(image_url), '/', 1) = list_id::text
    AND split_part(public.shared_photo_key(image_url), '/', 2) = item_id::text
    AND public.shared_list_image_allowed(public.shared_photo_key(image_url), true)
  );
DROP POLICY IF EXISTS "Members remove shared photos" ON public.shared_list_item_images;
CREATE POLICY "Members remove shared photos" ON public.shared_list_item_images FOR DELETE TO authenticated
  USING (public.shared_list_image_allowed(public.shared_photo_key(image_url), true));

-- Lock the item (and version it through a separate counter row) before counting.
-- The counter UPDATE serializes repeatable-read transactions too.
CREATE TABLE IF NOT EXISTS public.shared_photo_counts (
  item_id uuid PRIMARY KEY REFERENCES public.shared_list_items(id) ON DELETE CASCADE,
  count integer NOT NULL CHECK (count BETWEEN 0 AND 5)
);
ALTER TABLE public.shared_photo_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_photo_counts FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO public.shared_photo_counts (item_id, count)
SELECT item_id, count(*) FROM public.shared_list_item_images GROUP BY item_id ON CONFLICT (item_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.shared_list_item_images_cap()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_path text := public.shared_photo_key(NEW.image_url);
BEGIN
  IF auth.uid() IS DISTINCT FROM NEW.user_id
     OR split_part(v_path, '/', 1) <> NEW.list_id::text OR split_part(v_path, '/', 2) <> NEW.item_id::text
     OR NOT public.shared_list_image_allowed(v_path, true)
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'shared-list-images' AND o.name = v_path
         AND COALESCE(o.owner_id, o.owner::text) = NEW.user_id::text
     ) THEN
    RAISE EXCEPTION 'The photo must point to your upload for this item.' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.shared_photo_counts AS c (item_id, count) VALUES (NEW.item_id, 1)
    ON CONFLICT (item_id) DO UPDATE SET count = c.count + 1 WHERE c.count < 5;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An item can have up to 5 photos.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_list_item_images_cap() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_list_item_images_cap ON public.shared_list_item_images;
CREATE TRIGGER shared_list_item_images_cap BEFORE INSERT ON public.shared_list_item_images
  FOR EACH ROW EXECUTE FUNCTION public.shared_list_item_images_cap();

CREATE OR REPLACE FUNCTION public.queue_shared_photo_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'shared_list_item_images' THEN
    UPDATE public.shared_photo_counts SET count = count - 1 WHERE item_id = OLD.item_id;
    INSERT INTO public.shared_photo_cleanup (path, list_id)
      VALUES (public.shared_photo_key(OLD.image_url), OLD.list_id) ON CONFLICT DO NOTHING;
  ELSE
    -- Include uploads interrupted before their metadata was attached.
    INSERT INTO public.shared_photo_cleanup (path, list_id)
      SELECT name, OLD.list_id FROM storage.objects
       WHERE bucket_id = 'shared-list-images' AND name LIKE OLD.list_id::text || '/' || OLD.id::text || '/%'
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_shared_photo_deletion() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS queue_shared_photo_deletion ON public.shared_list_item_images;
CREATE TRIGGER queue_shared_photo_deletion AFTER DELETE ON public.shared_list_item_images
  FOR EACH ROW EXECUTE FUNCTION public.queue_shared_photo_deletion();
DROP TRIGGER IF EXISTS queue_shared_item_objects ON public.shared_list_items;
CREATE TRIGGER queue_shared_item_objects AFTER DELETE ON public.shared_list_items
  FOR EACH ROW EXECUTE FUNCTION public.queue_shared_photo_deletion();

-- Private bucket. Never expose UPDATE or DELETE through a broad Storage policy.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shared-list-images', 'shared-list-images', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Shared list members read shared photos" ON storage.objects;
CREATE POLICY "Shared list members read shared photos" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'shared-list-images' AND EXISTS (
    SELECT 1 FROM public.shared_list_item_images i WHERE public.shared_photo_key(i.image_url) = name
  ));
DROP POLICY IF EXISTS "Guard shared photo reads" ON storage.objects;
CREATE POLICY "Guard shared photo reads" ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'shared-list-images' OR EXISTS (
    SELECT 1 FROM public.shared_list_item_images i WHERE public.shared_photo_key(i.image_url) = name
  ));
CREATE OR REPLACE FUNCTION public.shared_photo_upload_allowed(p_name text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.shared_list_image_allowed(p_name, true) THEN RETURN false; END IF;
  RETURN (
    SELECT count(*) < 5 FROM storage.objects o
      WHERE o.bucket_id = 'shared-list-images' AND o.name LIKE regexp_replace(p_name, '[^/]+$', '') || '%'
        AND o.name <> p_name
        AND NOT EXISTS (SELECT 1 FROM public.shared_photo_cleanup WHERE path = o.name)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.shared_photo_upload_allowed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shared_photo_upload_allowed(text) TO authenticated;

DROP POLICY IF EXISTS "Shared list members upload shared photos" ON storage.objects;
CREATE POLICY "Shared list members upload shared photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'shared-list-images' AND public.shared_photo_upload_allowed(name));
DROP POLICY IF EXISTS "Guard shared photo uploads" ON storage.objects;
CREATE POLICY "Guard shared photo uploads" ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'shared-list-images' OR public.shared_photo_upload_allowed(name));
DROP POLICY IF EXISTS "Shared list members remove shared photos" ON storage.objects;
DROP POLICY IF EXISTS "Guard shared photo deletes" ON storage.objects;
CREATE POLICY "Guard shared photo deletes" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated, anon
  USING (bucket_id <> 'shared-list-images');
DROP POLICY IF EXISTS "Guard shared photo updates" ON storage.objects;
CREATE POLICY "Guard shared photo updates" ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated, anon
  USING (bucket_id <> 'shared-list-images') WITH CHECK (bucket_id <> 'shared-list-images');
DROP POLICY IF EXISTS "Guard anonymous shared photos" ON storage.objects;
CREATE POLICY "Guard anonymous shared photos" ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id <> 'shared-list-images') WITH CHECK (bucket_id <> 'shared-list-images');

-- Keep the deletion set across retries. The SQL transaction captures every member-list ID;
-- PostgREST's response page size cannot truncate the set.
ALTER TABLE public.shared_photo_cleanup ADD COLUMN IF NOT EXISTS removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
GRANT UPDATE (removed_at, last_attempt_at) ON public.shared_photo_cleanup TO service_role;

CREATE TABLE IF NOT EXISTS public.shared_account_deletions (
  user_id uuid PRIMARY KEY,
  list_ids uuid[] NOT NULL
);
ALTER TABLE public.shared_account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_account_deletions FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shared_lists_require_active_members()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Match the account-deletion lock order for both possible invitation directions.
  PERFORM 1 FROM auth.users WHERE id IN (NEW.user_a, NEW.user_b) ORDER BY id FOR KEY SHARE;
  IF (SELECT count(*) FROM auth.users WHERE id IN (NEW.user_a, NEW.user_b)) <> 2
     OR EXISTS (SELECT 1 FROM public.shared_account_deletions WHERE user_id IN (NEW.user_a, NEW.user_b)) THEN
    RAISE EXCEPTION 'Both shared-list members need active accounts.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.shared_lists_require_active_members() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shared_lists_require_active_members ON public.shared_lists;
CREATE TRIGGER shared_lists_require_active_members BEFORE INSERT ON public.shared_lists
  FOR EACH ROW EXECUTE FUNCTION public.shared_lists_require_active_members();

CREATE OR REPLACE FUNCTION public.prepare_shared_account_deletion(p_user_id uuid)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  PERFORM 1 FROM auth.users WHERE id = p_user_id FOR UPDATE;
  SELECT list_ids INTO v_ids FROM public.shared_account_deletions WHERE user_id = p_user_id;
  IF FOUND THEN RETURN v_ids; END IF;

  WITH deleted AS (
    DELETE FROM public.shared_lists WHERE user_a = p_user_id OR user_b = p_user_id RETURNING id
  )
  SELECT COALESCE(array_agg(id ORDER BY id), '{}') INTO v_ids FROM deleted;

  INSERT INTO public.shared_account_deletions (user_id, list_ids) VALUES (p_user_id, v_ids);
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION public.prepare_shared_account_deletion(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.prepare_shared_account_deletion(uuid) TO service_role;

-- Maintenance finds interrupted uploads even when the item still exists. Lock the item
-- before checking again, so attachment and cleanup cannot both claim the same object.
CREATE OR REPLACE FUNCTION public.queue_shared_photo_orphans()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_object record;
BEGIN
  FOR v_object IN
    SELECT o.name FROM storage.objects o
      WHERE o.bucket_id = 'shared-list-images' AND o.created_at < now() - interval '24 hours'
        AND split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND split_part(o.name, '/', 2) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND NOT EXISTS (SELECT 1 FROM public.shared_photo_cleanup WHERE path = o.name)
        AND NOT EXISTS (SELECT 1 FROM public.shared_list_item_images i WHERE public.shared_photo_key(i.image_url) = o.name)
      ORDER BY o.created_at LIMIT 100
  LOOP
    PERFORM 1 FROM public.shared_list_items WHERE id = split_part(v_object.name, '/', 2)::uuid FOR NO KEY UPDATE;
    INSERT INTO public.shared_photo_cleanup (path, list_id)
      SELECT v_object.name, split_part(v_object.name, '/', 1)::uuid
       WHERE NOT EXISTS (SELECT 1 FROM public.shared_list_item_images i WHERE public.shared_photo_key(i.image_url) = v_object.name)
      ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_shared_photo_orphans() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_shared_photo_orphans() TO service_role;

-- Conversion publishes one complete database snapshot. This receipt is private to the
-- source owner and survives a lost response so a retry finds the same shared list.
CREATE TABLE IF NOT EXISTS public.shared_list_conversions (
  source_id uuid NOT NULL REFERENCES public.custom_lists(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL,
  shared_id uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  item_map jsonb NOT NULL,
  PRIMARY KEY (source_id, recipient_id)
);
ALTER TABLE public.shared_list_conversions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_list_conversions FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.convert_personal_to_shared_list(
  p_source uuid, p_recipient uuid, p_name text, p_meanings jsonb, p_copy_notes boolean
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_source public.custom_lists%ROWTYPE;
  v_list uuid;
  v_item_map jsonb;
  v_status_map jsonb := '{}';
  v_type_map jsonb := '{}';
  v_row record;
  v_id uuid;
BEGIN
  IF v_user IS NULL OR p_recipient IS NULL OR p_recipient = v_user
     OR public.is_blocked_pair(v_user, p_recipient) THEN
    RAISE EXCEPTION 'This list cannot be shared with that account.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_source FROM public.custom_lists WHERE id = p_source AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Personal list unavailable.' USING ERRCODE = 'insufficient_privilege'; END IF;

  SELECT shared_id, item_map INTO v_list, v_item_map FROM public.shared_list_conversions
    WHERE source_id = p_source AND recipient_id = p_recipient;
  IF FOUND THEN RETURN jsonb_build_object('listId', v_list, 'items', v_item_map, 'reused', true); END IF;

  IF EXISTS (
    SELECT 1 FROM public.custom_list_statuses
     WHERE list_id = p_source AND COALESCE(p_meanings->>id::text, '') NOT IN ('wish', 'done', 'other')
  ) THEN
    RAISE EXCEPTION 'Review the current status mapping and try again.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.shared_lists (name, user_a, user_b, icon, color, show_location, show_price, show_rating, show_notes, show_photos)
  VALUES (btrim(p_name), v_user, p_recipient, v_source.icon, v_source.color, v_source.show_location,
          v_source.show_price, v_source.show_rating, v_source.show_notes, v_source.show_photos)
  RETURNING id INTO v_list;

  FOR v_row IN SELECT id, name, sort_order FROM public.custom_list_statuses WHERE list_id = p_source
  LOOP
    INSERT INTO public.shared_list_statuses (list_id, user_id, name, meaning, sort_order)
      VALUES (v_list, v_user, left(btrim(v_row.name), 40), p_meanings->>v_row.id::text, v_row.sort_order) RETURNING id INTO v_id;
    v_status_map := v_status_map || jsonb_build_object(v_row.id, v_id);
  END LOOP;
  DELETE FROM public.shared_list_statuses s WHERE s.list_id = v_list
    AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(v_status_map) m WHERE m.value = s.id::text)
    AND EXISTS (
      SELECT 1 FROM public.shared_list_statuses mapped
       WHERE mapped.list_id = v_list AND mapped.meaning = s.meaning
         AND EXISTS (SELECT 1 FROM jsonb_each_text(v_status_map) m WHERE m.value = mapped.id::text)
    );

  FOR v_row IN SELECT id, name, color, icon, sort_order FROM public.custom_list_types WHERE list_id = p_source
  LOOP
    INSERT INTO public.shared_list_types (list_id, user_id, name, color, icon, sort_order)
      VALUES (v_list, v_user, left(btrim(v_row.name), 40), v_row.color, v_row.icon, v_row.sort_order) RETURNING id INTO v_id;
    v_type_map := v_type_map || jsonb_build_object(v_row.id, v_id);
  END LOOP;

  WITH source_items AS MATERIALIZED (
    SELECT i.*, gen_random_uuid() AS shared_item_id FROM public.custom_list_items i
      WHERE i.list_id = p_source AND i.user_id = v_user
  ), copied AS (
    INSERT INTO public.shared_list_items (id, list_id, added_by, name, apple_place_id, status_id, status, visited_at, notes, type_ids)
      SELECT i.shared_item_id, v_list, v_user, i.name, i.apple_place_id, (v_status_map->>i.status_id::text)::uuid,
             CASE WHEN i.status = 'done' THEN 'went_to' ELSE 'to_go' END, i.completed_at,
             CASE WHEN p_copy_notes AND v_source.show_notes THEN i.notes END,
             ARRAY(SELECT DISTINCT (v_type_map->>t.id::text)::uuid
               FROM unnest(i.type_ids || ARRAY[i.type_id]) AS t(id) WHERE v_type_map ? t.id::text)
        FROM source_items i
      RETURNING id
  )
  SELECT COALESCE(jsonb_object_agg(s.id, c.id), '{}') INTO v_item_map
    FROM copied c JOIN source_items s ON s.shared_item_id = c.id;

  INSERT INTO public.shared_list_conversions (source_id, recipient_id, shared_id, item_map)
    VALUES (p_source, p_recipient, v_list, v_item_map);
  RETURN jsonb_build_object('listId', v_list, 'items', v_item_map, 'reused', false);
END;
$$;
REVOKE ALL ON FUNCTION public.convert_personal_to_shared_list(uuid, uuid, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_personal_to_shared_list(uuid, uuid, text, jsonb, boolean) TO authenticated;
