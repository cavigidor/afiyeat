-- Restores direct cache reads (CP10 rollback). Changes no data.
GRANT SELECT ON public.place_cache TO anon, authenticated;
DROP FUNCTION IF EXISTS public.apple_place_ids_visible(text[]);
DO $$
BEGIN
  IF to_regclass('public.apple_place_cache') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.apple_place_cache TO authenticated';
  END IF;
END $$;
