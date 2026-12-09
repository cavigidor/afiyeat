-- =====================================================================
-- My Restaurants: optional Cuisine (CP9). PROPOSAL - not applied anywhere hosted.
--
-- Why a database change: My Restaurants lives in public.restaurants, not in
-- custom lists, so the Lists V2 owner-field tables (custom_list_item_owner_
-- values, keyed by a custom-list item) can't hold its details. This adds the
-- same kind of owner-only row for a restaurant, in the same shape ("values"
-- jsonb with the field key c_cuisine, as Restaurants preset lists use), so
-- the app and the achievement rules treat both the same way.
--
-- Changes NO existing table, column, policy, function or grant. Old app
-- versions never read or write this table, so they can't erase it.
--
-- Privacy: readable and writable by the restaurant's owner only - like list
-- item details (Lists V2 decision O2). Followers, strangers and signed-out
-- visitors get nothing; no existing function reads it.
--
-- Deleting the restaurant or the account deletes the row (cascades).
-- No transaction statements: the migration runner supplies the transaction.
-- Safe to run twice. Rollback: my_restaurants_cuisine_rollback.sql.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.restaurant_owner_values (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  "values"      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  -- Only the fields My Restaurants offers (today just Cuisine), each a short text.
  CONSTRAINT restaurant_owner_values_shape CHECK (
    jsonb_typeof("values") = 'object'
    AND ("values" - 'c_cuisine') = '{}'::jsonb
    AND (NOT "values" ? 'c_cuisine'
         OR (jsonb_typeof("values" -> 'c_cuisine') = 'string'
             AND char_length(btrim("values" ->> 'c_cuisine')) BETWEEN 1 AND 60))
  )
);
CREATE INDEX IF NOT EXISTS restaurant_owner_values_user_idx ON public.restaurant_owner_values (user_id);

-- Table privileges before row-level security. Supabase's default privileges
-- would otherwise also give anon access.
REVOKE ALL ON public.restaurant_owner_values FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restaurant_owner_values TO authenticated;

CREATE OR REPLACE FUNCTION public.restaurant_owner_values_touch()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.restaurant_owner_values_touch() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS restaurant_owner_values_touch ON public.restaurant_owner_values;
CREATE TRIGGER restaurant_owner_values_touch BEFORE INSERT OR UPDATE ON public.restaurant_owner_values
  FOR EACH ROW EXECUTE FUNCTION public.restaurant_owner_values_touch();

ALTER TABLE public.restaurant_owner_values ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manages restaurant details" ON public.restaurant_owner_values;
CREATE POLICY "Owner manages restaurant details" ON public.restaurant_owner_values
  FOR ALL TO authenticated
  USING (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = restaurant_id AND r.user_id = auth.uid())
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = restaurant_id AND r.user_id = auth.uid())
  );
