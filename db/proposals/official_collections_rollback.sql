-- Undo official_collections.sql (CP11). Removes the designations (the lists and their items stay,
-- as their admin's private lists) and restores CP15's apple_place_ids_visible.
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
  ) x
  WHERE x.apple_place_id IS NOT NULL AND cardinality(p_ids) <= 200;
$$;
REVOKE ALL ON FUNCTION public.apple_place_ids_visible(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apple_place_ids_visible(text[]) TO authenticated, service_role;

-- CP15 additions first (the trigger lives on custom_lists; the lists themselves are untouched).
DROP TRIGGER IF EXISTS official_list_stays_private ON public.custom_lists;
DROP FUNCTION IF EXISTS public.official_list_stays_private();
DROP FUNCTION IF EXISTS public.my_official_list_ids();
DROP FUNCTION IF EXISTS public.official_collection_place_ids(text[]);
DROP FUNCTION IF EXISTS public.get_official_collection(uuid);
DROP FUNCTION IF EXISTS public.get_official_collections(text);
DROP FUNCTION IF EXISTS public.remove_official_collection(uuid);
DROP FUNCTION IF EXISTS public.set_official_collection_status(uuid, text);
DROP FUNCTION IF EXISTS public.save_official_collection(uuid, text, text, text, text, text, integer);
DROP TABLE IF EXISTS public.official_collections;
