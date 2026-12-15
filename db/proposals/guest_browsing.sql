-- =====================================================================
-- Guest browsing (CP17). PROPOSAL - not applied anywhere hosted.
--
-- Lets people without an account browse, read-only:
--   * Afiyeat Picks collections that are PUBLISHED *and* approved for guests by an admin;
--   * profiles whose owner turned on "Allow people without an account to view my public profile"
--     (and whose profile is not private);
--   * lists on such a profile whose owner separately turned on guest viewing for that list.
--
-- Nothing becomes visible by default: every existing profile, list and collection starts off.
-- No anonymous Supabase Auth user is involved, and no existing table or policy changes: guests get no
-- access to any raw table. One existing function changes (CP17.1, section 7): get_shared_preview, so a
-- shared link shows signed-out visitors only what guest browsing would. Everything they can read goes through the public.guest_*
-- entry points below, which return explicit allowlists (names, avatars, list names and presets,
-- item names, editorial notes) and re-check eligibility on every call. Never notes written by
-- people, ratings, prices, statuses, visit dates, addresses, coordinates, Apple place IDs,
-- photos, emails, settings or storage paths.
--
-- Layout
--   afiyeat_guest (schema)       not exposed by the API (PostgREST serves only `public`).
--     profile_settings           owner's guest switch for their profile   (no grants to app roles)
--     list_settings              owner's guest switch per list            (no grants to app roles)
--     *_impl / *_eligible        SECURITY DEFINER, owned by the migration role, search_path = '',
--                                every reference schema-qualified.
--   public.guest_*               SECURITY INVOKER entry points, EXECUTE granted explicitly.
--   public.my_guest_visibility / set_my_guest_profile_visibility / set_my_guest_list_visibility
--                                the owner's own settings (signed in only).
--   public.set_official_collection_guest_visibility / official_collection_guest_visibility
--                                admin approval of a collection for guests (editorial owner, as CP15).
--   official_collections.guest_visible (+ approved_at / approved_by)   default false.
--
-- Signed-in callers: the guest entry points still refuse a profile or list across a block
-- (is_blocked_pair), so they can never be used to get around one. Signed-in access through the
-- existing tables and policies is unchanged.
-- Revoking (owner switch off, profile made private, list made private/anonymous, moderation, block,
-- collection unpublished or un-approved) takes effect on the next request.
--
-- Requires: official_collections.sql (CP11/CP15) applied first.
-- No transaction statements: the runner supplies the transaction. Safe to run twice.
-- Rollback: guest_browsing_rollback.sql - DESTRUCTIVE (deletes every guest consent setting); by hand only,
-- with owner approval, never automatically.
-- =====================================================================

DO $guard$
BEGIN
  IF to_regclass('public.official_collections') IS NULL THEN
    RAISE EXCEPTION 'guest_browsing.sql needs official_collections.sql applied first';
  END IF;
END
$guard$;

CREATE SCHEMA IF NOT EXISTS afiyeat_guest;
REVOKE ALL ON SCHEMA afiyeat_guest FROM PUBLIC;
-- USAGE only, so the public.guest_* entry points (SECURITY INVOKER) can call the definer
-- implementations. The tables in this schema have no grants at all.
GRANT USAGE ON SCHEMA afiyeat_guest TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Settings (owner switches) and the collection approval
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS afiyeat_guest.profile_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  allow_guests boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS afiyeat_guest.list_settings (
  list_id uuid PRIMARY KEY REFERENCES public.custom_lists(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  allow_guests boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS list_settings_user_idx ON afiyeat_guest.list_settings (user_id) WHERE allow_guests;

REVOKE ALL ON afiyeat_guest.profile_settings, afiyeat_guest.list_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON afiyeat_guest.profile_settings, afiyeat_guest.list_settings TO service_role;
ALTER TABLE afiyeat_guest.profile_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE afiyeat_guest.list_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.official_collections
  ADD COLUMN IF NOT EXISTS guest_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guest_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS guest_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS official_collections_guest_idx
  ON public.official_collections (preset_key, sort_order) WHERE status = 'published' AND guest_visible;

-- ---------------------------------------------------------------------
-- 2. Eligibility (the single rules every reader uses)
-- ---------------------------------------------------------------------
-- The fourteen Lists V2 presets, by the icon a list stores (src/lib/listPresets.ts). Only lists with a
-- preset icon can be shown to guests.
CREATE OR REPLACE FUNCTION afiyeat_guest.preset_for_icon(p_icon text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT x.key FROM (VALUES
    ('🍽️', 'restaurants'), ('🍸', 'drinks'), ('🫘', 'coffee_beans'), ('🎬', 'movies'),
    ('🛍️', 'stores'), ('🌍', 'travel'), ('☕', 'coffee_shops'), ('📺', 'shows'),
    ('📚', 'books'), ('🎵', 'concerts'), ('🍷', 'wines'), ('🍺', 'beers'),
    ('🍹', 'bars_nightlife'), ('🎟️', 'things_to_do')
  ) AS x(icon, key)
  WHERE x.icon = p_icon;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.profile_eligible(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN afiyeat_guest.profile_settings s ON s.user_id = p.user_id
     WHERE p.user_id = p_user_id
       AND s.allow_guests
       AND NOT COALESCE(p.is_private, false)
       AND p.username IS NOT NULL
       AND NOT public.is_moderation_hidden('user', p.user_id, p.user_id)
       -- A signed-in caller never gets around a block through these readers.
       AND (auth.uid() IS NULL OR NOT public.is_blocked_pair(auth.uid(), p.user_id))
  );
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.list_eligible(p_user_id uuid, p_list_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT afiyeat_guest.profile_eligible(p_user_id) AND EXISTS (
    SELECT 1
      FROM public.custom_lists l
      JOIN afiyeat_guest.list_settings s ON s.list_id = l.id AND s.user_id = l.user_id
     WHERE l.id = p_list_id
       AND l.user_id = p_user_id                       -- the owner in the URL must be the real owner
       AND s.allow_guests
       AND l.visibility = 'profile'                    -- never 'private' or legacy 'anonymous'
       AND afiyeat_guest.preset_for_icon(l.icon) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.official_collections oc WHERE oc.list_id = l.id)
       AND NOT public.is_moderation_hidden('custom_list', l.id, l.user_id)
  );
$$;

-- Clamp paging: default 20, at most 50; offset at most 10000.
CREATE OR REPLACE FUNCTION afiyeat_guest.page_limit(p_limit integer)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50); $$;
CREATE OR REPLACE FUNCTION afiyeat_guest.page_offset(p_offset integer)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT LEAST(GREATEST(COALESCE(p_offset, 0), 0), 10000); $$;

-- ---------------------------------------------------------------------
-- 3. Readers (implementations)
-- ---------------------------------------------------------------------
-- A collection guests may see: published, approved for guests, and neither the collection's list nor
-- (for counts and items) an item moderation-hidden. CP17.1: moderation applies here too.
CREATE OR REPLACE FUNCTION afiyeat_guest.collection_visible(p_list_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.official_collections oc
      JOIN public.custom_lists l ON l.id = oc.list_id
     WHERE oc.list_id = p_list_id
       AND oc.status = 'published' AND oc.guest_visible
       AND NOT public.is_moderation_hidden('custom_list', l.id, l.user_id)
  );
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.collection_item_count(p_list_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::integer FROM public.custom_list_items i
   JOIN public.custom_lists l ON l.id = i.list_id AND l.user_id = i.user_id
   WHERE i.list_id = p_list_id
     AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id);
$$;

-- Collections, filtered by preset on the server (CP17.1) and paged: every collection of every preset is
-- reachable by paging, whatever the total.
CREATE OR REPLACE FUNCTION afiyeat_guest.collections_impl(p_preset text, p_limit integer, p_offset integer)
RETURNS TABLE (list_id uuid, title text, description text, preset_key text, city text, cover text, item_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT oc.list_id, oc.title, oc.description, oc.preset_key, oc.city, oc.cover,
         afiyeat_guest.collection_item_count(oc.list_id)
    FROM public.official_collections oc
   WHERE oc.status = 'published' AND oc.guest_visible
     AND (p_preset IS NULL OR oc.preset_key = p_preset)
     AND afiyeat_guest.collection_visible(oc.list_id)
   ORDER BY oc.sort_order, oc.published_at DESC NULLS LAST, oc.title, oc.list_id
   LIMIT afiyeat_guest.page_limit(p_limit) OFFSET afiyeat_guest.page_offset(p_offset);
$$;

-- The preset filter chips: every preset that has at least one guest-visible collection, with its count
-- (at most 14 rows), so a chip never depends on which page has been loaded.
CREATE OR REPLACE FUNCTION afiyeat_guest.collection_presets_impl()
RETURNS TABLE (preset_key text, collection_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT oc.preset_key, count(*)::integer
    FROM public.official_collections oc
   WHERE oc.status = 'published' AND oc.guest_visible
     AND afiyeat_guest.collection_visible(oc.list_id)
   GROUP BY oc.preset_key
   ORDER BY oc.preset_key;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.collection_impl(p_list_id uuid, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'list_id', oc.list_id, 'title', oc.title, 'description', oc.description,
    'preset_key', oc.preset_key, 'city', oc.city, 'cover', oc.cover,
    'source_label', 'Afiyeat Picks',
    'item_count', afiyeat_guest.collection_item_count(oc.list_id),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        -- The item id is only used to reopen Save after signing in (it is not a place id).
        'id', x.id, 'name', x.name, 'note', x.note) ORDER BY x.created_at, x.id)
        FROM (
          SELECT i.id, i.name, NULLIF(btrim(i.notes), '') AS note, i.created_at
            FROM public.custom_list_items i
            JOIN public.custom_lists l ON l.id = i.list_id AND l.user_id = i.user_id
           WHERE i.list_id = oc.list_id
             AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)
           ORDER BY i.created_at, i.id
           LIMIT afiyeat_guest.page_limit(p_limit) OFFSET afiyeat_guest.page_offset(p_offset)
        ) x), '[]'::jsonb)
  )
  FROM public.official_collections oc
  WHERE oc.list_id = p_list_id AND oc.status = 'published' AND oc.guest_visible
    AND afiyeat_guest.collection_visible(oc.list_id);
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.search_profiles_impl(p_query text, p_limit integer, p_offset integer)
RETURNS TABLE (user_id uuid, username text, display_name text, avatar_emoji text, avatar_color text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  q text := btrim(COALESCE(p_query, ''));
  pat text;
BEGIN
  IF char_length(q) < 2 OR char_length(q) > 50 THEN
    RETURN;
  END IF;
  -- LIKE wildcards in the query are literal.
  pat := replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_');
  RETURN QUERY
    SELECT p.user_id, p.username, p.display_name, p.avatar_emoji, p.avatar_color
      FROM public.profiles p
      JOIN afiyeat_guest.profile_settings s ON s.user_id = p.user_id AND s.allow_guests
     WHERE (lower(p.username) LIKE pat || '%' OR lower(COALESCE(p.display_name, '')) LIKE '%' || pat || '%')
       AND afiyeat_guest.profile_eligible(p.user_id)
     ORDER BY (lower(p.username) = lower(q)) DESC, (lower(p.username) LIKE pat || '%') DESC, p.username, p.user_id
     LIMIT afiyeat_guest.page_limit(p_limit) OFFSET afiyeat_guest.page_offset(p_offset);
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.profile_impl(p_user_id uuid, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'display_name', p.display_name,
    'avatar_emoji', p.avatar_emoji, 'avatar_color', p.avatar_color,
    'list_count', (SELECT count(*)::integer FROM public.custom_lists l
                    WHERE l.user_id = p.user_id AND afiyeat_guest.list_eligible(p.user_id, l.id)),
    'lists', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'list_id', x.id, 'name', x.name, 'preset_key', x.preset_key, 'icon', x.icon, 'color', x.color,
        'item_count', x.item_count) ORDER BY x.sort_order NULLS LAST, x.created_at, x.id)
        FROM (
          SELECT l.id, l.name, afiyeat_guest.preset_for_icon(l.icon) AS preset_key, l.icon, l.color,
                 l.sort_order, l.created_at,
                 (SELECT count(*)::integer FROM public.custom_list_items i
                   WHERE i.list_id = l.id AND i.user_id = l.user_id
                     AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)) AS item_count
            FROM public.custom_lists l
           WHERE l.user_id = p.user_id AND afiyeat_guest.list_eligible(p.user_id, l.id)
           ORDER BY l.sort_order NULLS LAST, l.created_at, l.id
           LIMIT afiyeat_guest.page_limit(p_limit) OFFSET afiyeat_guest.page_offset(p_offset)
        ) x), '[]'::jsonb)
  )
  FROM public.profiles p
  WHERE p.user_id = p_user_id AND afiyeat_guest.profile_eligible(p_user_id);
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.list_impl(p_user_id uuid, p_list_id uuid, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'list_id', l.id, 'user_id', l.user_id, 'name', l.name,
    'preset_key', afiyeat_guest.preset_for_icon(l.icon), 'icon', l.icon, 'color', l.color,
    'item_count', (SELECT count(*)::integer FROM public.custom_list_items i
                    WHERE i.list_id = l.id AND i.user_id = l.user_id
                      AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)),
    'owner', (SELECT jsonb_build_object('user_id', p.user_id, 'username', p.username, 'display_name', p.display_name,
                                        'avatar_emoji', p.avatar_emoji, 'avatar_color', p.avatar_color)
                FROM public.profiles p WHERE p.user_id = l.user_id),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', x.name, 'categories', x.categories) ORDER BY x.created_at, x.id)
        FROM (
          SELECT i.id, i.name, i.created_at,
                 -- The list's own category names for the item (e.g. "Red"): its organisation, not its content.
                 COALESCE((SELECT jsonb_agg(t.name ORDER BY t.name)
                             FROM public.custom_list_types t
                            WHERE t.list_id = l.id
                              AND (t.id = i.type_id OR t.id = ANY (COALESCE(i.type_ids, ARRAY[]::uuid[])))), '[]'::jsonb) AS categories
            FROM public.custom_list_items i
           WHERE i.list_id = l.id AND i.user_id = l.user_id
             AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)
           ORDER BY i.created_at, i.id
           LIMIT afiyeat_guest.page_limit(p_limit) OFFSET afiyeat_guest.page_offset(p_offset)
        ) x), '[]'::jsonb)
  )
  FROM public.custom_lists l
  WHERE l.id = p_list_id AND l.user_id = p_user_id AND afiyeat_guest.list_eligible(p_user_id, p_list_id);
$$;

-- ---------------------------------------------------------------------
-- 4. Owner settings and admin approval (implementations)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION afiyeat_guest.my_visibility_impl()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'profile', COALESCE((SELECT s.allow_guests FROM afiyeat_guest.profile_settings s WHERE s.user_id = auth.uid()), false),
    'lists', COALESCE((SELECT jsonb_agg(s.list_id ORDER BY s.list_id) FROM afiyeat_guest.list_settings s
                        JOIN public.custom_lists l ON l.id = s.list_id AND l.user_id = s.user_id
                       WHERE s.user_id = auth.uid() AND s.allow_guests), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.set_profile_impl(p_allow boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_allow IS NULL THEN
    RAISE EXCEPTION 'invalid_value' USING ERRCODE = '22023';
  END IF;
  INSERT INTO afiyeat_guest.profile_settings (user_id, allow_guests, updated_at)
  VALUES (auth.uid(), p_allow, now())
  ON CONFLICT (user_id) DO UPDATE SET allow_guests = EXCLUDED.allow_guests, updated_at = now();
  RETURN p_allow;
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.set_list_impl(p_list_id uuid, p_allow boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_icon text;
  v_visibility text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_allow IS NULL THEN
    RAISE EXCEPTION 'invalid_value' USING ERRCODE = '22023';
  END IF;
  SELECT l.icon, l.visibility INTO v_icon, v_visibility
    FROM public.custom_lists l WHERE l.id = p_list_id AND l.user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_your_list' USING ERRCODE = '42501';
  END IF;
  IF p_allow THEN
    -- Turning it on needs an eligible list; turning it off always works.
    IF afiyeat_guest.preset_for_icon(v_icon) IS NULL THEN
      RAISE EXCEPTION 'not_a_preset_list' USING ERRCODE = '22023';
    END IF;
    IF v_visibility <> 'profile' THEN
      RAISE EXCEPTION 'list_not_on_profile' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.official_collections oc WHERE oc.list_id = p_list_id) THEN
      RAISE EXCEPTION 'official_collection' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO afiyeat_guest.list_settings (list_id, user_id, allow_guests, updated_at)
  VALUES (p_list_id, auth.uid(), p_allow, now())
  ON CONFLICT (list_id) DO UPDATE SET allow_guests = EXCLUDED.allow_guests, user_id = EXCLUDED.user_id, updated_at = now();
  RETURN p_allow;
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.set_collection_impl(p_list_id uuid, p_visible boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_visible IS NULL THEN
    RAISE EXCEPTION 'invalid_value' USING ERRCODE = '22023';
  END IF;
  -- The editorial owner (the admin who owns the list), the same rule as publishing (CP15).
  UPDATE public.official_collections oc
     SET guest_visible = p_visible,
         guest_approved_at = CASE WHEN p_visible THEN now() END,
         guest_approved_by = CASE WHEN p_visible THEN auth.uid() END,
         updated_at = now()
    FROM public.custom_lists l
   WHERE oc.list_id = p_list_id AND l.id = oc.list_id AND l.user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN p_visible;
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_guest.collection_state_impl(p_list_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT oc.guest_visible INTO v
    FROM public.official_collections oc JOIN public.custom_lists l ON l.id = oc.list_id
   WHERE oc.list_id = p_list_id AND l.user_id = auth.uid();
  RETURN v; -- NULL: not your collection
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Entry points (public, SECURITY INVOKER, explicitly granted)
-- ---------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.my_guest_visibility()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.my_visibility_impl(); $$;

CREATE OR REPLACE FUNCTION public.set_my_guest_profile_visibility(p_allow boolean)
RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.set_profile_impl(p_allow); $$;

CREATE OR REPLACE FUNCTION public.set_my_guest_list_visibility(p_list_id uuid, p_allow boolean)
RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.set_list_impl(p_list_id, p_allow); $$;

CREATE OR REPLACE FUNCTION public.set_official_collection_guest_visibility(p_list_id uuid, p_visible boolean)
RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.set_collection_impl(p_list_id, p_visible); $$;

CREATE OR REPLACE FUNCTION public.official_collection_guest_visibility(p_list_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT afiyeat_guest.collection_state_impl(p_list_id); $$;

-- ---------------------------------------------------------------------
-- 6. Grants: nothing by default, then exactly what each caller needs
-- ---------------------------------------------------------------------
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA afiyeat_guest FROM PUBLIC, anon, authenticated;

-- Readers: guests and signed-in people.
GRANT EXECUTE ON FUNCTION afiyeat_guest.collections_impl(text, integer, integer),
                          afiyeat_guest.collection_presets_impl(),
                          afiyeat_guest.collection_impl(uuid, integer, integer),
                          afiyeat_guest.search_profiles_impl(text, integer, integer),
                          afiyeat_guest.profile_impl(uuid, integer, integer),
                          afiyeat_guest.list_impl(uuid, uuid, integer, integer)
  TO anon, authenticated;
-- Owner settings and admin approval: signed in only.
GRANT EXECUTE ON FUNCTION afiyeat_guest.my_visibility_impl(),
                          afiyeat_guest.set_profile_impl(boolean),
                          afiyeat_guest.set_list_impl(uuid, boolean),
                          afiyeat_guest.set_collection_impl(uuid, boolean),
                          afiyeat_guest.collection_state_impl(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.guest_collections(text, integer, integer),
                       public.guest_collection_presets(),
                       public.guest_collection(uuid, integer, integer),
                       public.guest_search_profiles(text, integer, integer),
                       public.guest_profile(uuid, integer, integer),
                       public.guest_list(uuid, uuid, integer, integer),
                       public.my_guest_visibility(),
                       public.set_my_guest_profile_visibility(boolean),
                       public.set_my_guest_list_visibility(uuid, boolean),
                       public.set_official_collection_guest_visibility(uuid, boolean),
                       public.official_collection_guest_visibility(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_collections(text, integer, integer),
                          public.guest_collection_presets(),
                          public.guest_collection(uuid, integer, integer),
                          public.guest_search_profiles(text, integer, integer),
                          public.guest_profile(uuid, integer, integer),
                          public.guest_list(uuid, uuid, integer, integer)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_guest_visibility(),
                          public.set_my_guest_profile_visibility(boolean),
                          public.set_my_guest_list_visibility(uuid, boolean),
                          public.set_official_collection_guest_visibility(uuid, boolean),
                          public.official_collection_guest_visibility(uuid)
  TO authenticated;

-- ---------------------------------------------------------------------
-- 7. Shared links (CP17.1): signed-out previews follow the guest switches
-- ---------------------------------------------------------------------
-- PM decision: a shared link must not show more to someone without an account than guest browsing does.
-- Replaces get_shared_preview (last defined in 20261030120000_list_visibility_and_anonymous_discovery.sql).
--   signed out, custom_list  only a list guest-eligible under section 2 (both owner switches on, the real
--                            owner, profile-visible preset list, not an official list, nothing hidden).
--                            Guest-safe fields only: name, icon, colour, count, item names and categories,
--                            owner name and avatar. No addresses, coordinates, Apple place IDs or notes.
--                            Counts and items exclude moderation-hidden items and items the owner didn't add.
--   signed out, restaurant   nothing (sign in to view).
--   recipe                   unchanged: explicitly public recipes, for everyone.
--   signed in                unchanged from 20261030120000 (block checks included).
CREATE OR REPLACE FUNCTION public.get_shared_preview(p_type text, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
  v_owner uuid;
  v_signed_in boolean := auth.uid() IS NOT NULL;
  v_list jsonb;
BEGIN
  IF p_type = 'restaurant' THEN
    IF NOT v_signed_in THEN
      RETURN NULL;
    END IF;
    SELECT jsonb_build_object(
             'type', 'restaurant', 'id', r.id, 'name', r.name, 'address', r.address,
             'category', r.category, 'rating', r.rating, 'price_level', r.price_level,
             'status', r.status, 'latitude', r.latitude, 'longitude', r.longitude,
             'place_id', r.place_id, 'apple_place_id', r.apple_place_id),
           r.user_id
      INTO v_result, v_owner
      FROM public.restaurants r
      JOIN public.profiles p ON p.user_id = r.user_id
     WHERE r.id = p_id AND p.is_private = false
       AND NOT public.is_moderation_hidden('restaurant', r.id, r.user_id);

  ELSIF p_type = 'recipe' THEN
    SELECT jsonb_build_object(
             'type', 'recipe', 'id', x.id, 'title', x.title, 'description', x.description,
             'prep_time_minutes', x.prep_time_minutes, 'cook_time_minutes', x.cook_time_minutes,
             'servings', x.servings, 'difficulty', x.difficulty, 'cook_temp', x.cook_temp,
             'cook_temp_unit', x.cook_temp_unit, 'ingredients', x.ingredients,
             'instructions', x.instructions, 'tags', x.tags, 'image_url', x.image_url),
           x.user_id
      INTO v_result, v_owner
      FROM public.recipes x
     WHERE x.id = p_id AND x.is_public = true
       AND NOT public.is_moderation_hidden('recipe', x.id, x.user_id);

  ELSIF p_type = 'custom_list' AND NOT v_signed_in THEN
    SELECT l.user_id INTO v_owner FROM public.custom_lists l WHERE l.id = p_id;
    IF v_owner IS NULL OR NOT afiyeat_guest.list_eligible(v_owner, p_id) THEN
      RETURN NULL;
    END IF;
    v_list := afiyeat_guest.list_impl(v_owner, p_id, 12, 0);
    IF v_list IS NULL THEN
      RETURN NULL;
    END IF;
    v_result := jsonb_build_object(
      'type', 'custom_list', 'id', p_id, 'name', v_list->'name', 'icon', v_list->'icon',
      'color', v_list->'color', 'item_count', v_list->'item_count', 'items', v_list->'items');

  ELSIF p_type = 'custom_list' THEN
    SELECT jsonb_build_object(
             'type', 'custom_list', 'id', l.id, 'name', l.name, 'icon', l.icon, 'color', l.color,
             'item_count', (SELECT count(*) FROM public.custom_list_items i WHERE i.list_id = l.id AND i.user_id = l.user_id
               AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)),
             'items', COALESCE((
               SELECT jsonb_agg(jsonb_build_object('name', i.name, 'address', i.address, 'apple_place_id', i.apple_place_id))
                 FROM (SELECT ci.name, ci.address, ci.apple_place_id
                         FROM public.custom_list_items ci
                        WHERE ci.list_id = l.id AND ci.user_id = l.user_id
                          AND NOT public.is_moderation_hidden('custom_list_item', ci.id, ci.user_id)
                        ORDER BY ci.created_at DESC
                        LIMIT 12) i), '[]'::jsonb)),
           l.user_id
      INTO v_result, v_owner
      FROM public.custom_lists l
      JOIN public.profiles p ON p.user_id = l.user_id
     WHERE l.id = p_id AND p.is_private = false
       AND l.visibility = 'profile'
       AND NOT public.is_moderation_hidden('custom_list', l.id, l.user_id);

  ELSE
    RETURN NULL;
  END IF;

  IF v_result IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_signed_in AND public.is_blocked_pair(auth.uid(), v_owner) THEN
    RETURN NULL;
  END IF;

  RETURN v_result || jsonb_build_object(
    'owner', (SELECT jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name, 'username', p.username,
                                        'avatar_emoji', p.avatar_emoji, 'avatar_color', p.avatar_color)
                FROM public.profiles p WHERE p.user_id = v_owner));
END;
$$;
REVOKE ALL ON FUNCTION public.get_shared_preview(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_preview(text, uuid) TO anon, authenticated;
