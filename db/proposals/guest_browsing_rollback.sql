-- =====================================================================
-- Rollback of guest_browsing.sql (CP17). Removes guest browsing completely:
-- the public.guest_* entry points, the owner/admin setting functions, the afiyeat_guest schema
-- (with every owner's guest switches) and the official_collections approval columns.
--
-- Guests lose access on the next request. Owners' switches are deleted, so applying
-- guest_browsing.sql again starts everyone at "off" (the safe default).
-- Nothing else changes: lists, profiles, collections and their contents are untouched.
--
-- !! DESTRUCTIVE: this permanently deletes every owner's guest consent (profile and list switches)
-- !! and every collection's guest approval. They cannot be recovered from this file. Run it only by
-- !! hand, with owner approval, never from an automated job or as part of a routine deploy.
--
-- get_shared_preview is NOT returned to its pre-CP17 form (which showed signed-out visitors any
-- profile list of a public profile, with addresses). Without the consent tables nobody has opted in,
-- so signed-out list and place previews return nothing; recipes and signed-in previews are unchanged.
-- No transaction statements: the runner supplies the transaction. Safe to run twice.
-- =====================================================================

DROP FUNCTION IF EXISTS public.guest_collections(text, integer, integer);
DROP FUNCTION IF EXISTS public.guest_collection_presets();
DROP FUNCTION IF EXISTS public.guest_collection(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.guest_search_profiles(text, integer, integer);
DROP FUNCTION IF EXISTS public.guest_profile(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.guest_list(uuid, uuid, integer, integer);
DROP FUNCTION IF EXISTS public.my_guest_visibility();
DROP FUNCTION IF EXISTS public.set_my_guest_profile_visibility(boolean);
DROP FUNCTION IF EXISTS public.set_my_guest_list_visibility(uuid, boolean);
DROP FUNCTION IF EXISTS public.set_official_collection_guest_visibility(uuid, boolean);
DROP FUNCTION IF EXISTS public.official_collection_guest_visibility(uuid);

-- Before the schema goes: get_shared_preview must stop calling into it.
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
    -- The guest switches are gone, so no owner has consented: sign in to view.
    RETURN NULL;

  ELSIF p_type = 'custom_list' THEN
    SELECT jsonb_build_object(
             'type', 'custom_list', 'id', l.id, 'name', l.name, 'icon', l.icon, 'color', l.color,
             'item_count', (SELECT count(*) FROM public.custom_list_items i WHERE i.list_id = l.id),
             'items', COALESCE((
               SELECT jsonb_agg(jsonb_build_object('name', i.name, 'address', i.address, 'apple_place_id', i.apple_place_id))
                 FROM (SELECT ci.name, ci.address, ci.apple_place_id
                         FROM public.custom_list_items ci
                        WHERE ci.list_id = l.id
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

DROP SCHEMA IF EXISTS afiyeat_guest CASCADE;

DROP INDEX IF EXISTS public.official_collections_guest_idx;
DO $cols$
BEGIN
  IF to_regclass('public.official_collections') IS NOT NULL THEN
    ALTER TABLE public.official_collections
      DROP COLUMN IF EXISTS guest_visible,
      DROP COLUMN IF EXISTS guest_approved_at,
      DROP COLUMN IF EXISTS guest_approved_by;
  END IF;
END
$cols$;
