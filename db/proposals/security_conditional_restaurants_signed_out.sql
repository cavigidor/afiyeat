-- CONDITIONAL (CP9). Apply only if the production preflight (section 4) shows that signed-out
-- visitors can read rows of public.restaurants - i.e. anon can execute is_moderator() or the
-- restaurants policies differ from the repository. In the repository's schema such reads already fail.
-- The app never reads restaurants signed out (PublicRestaurant uses get_shared_preview).
-- Rollback: ALTER POLICY "Users can view restaurants of public profiles" ON public.restaurants TO public;
ALTER POLICY "Users can view restaurants of public profiles" ON public.restaurants TO authenticated;
