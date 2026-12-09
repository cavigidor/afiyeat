-- =====================================================================
-- CP9 security fixes. PROPOSAL - not applied anywhere hosted.
--
-- Each fix is for a problem confirmed against the repository's migrations
-- (replayed in tests/securityHardening.db.test.ts, which shows each one
-- exploitable first). Production must be checked with the read-only
-- package (docs/release/cp9/PREFLIGHT_READONLY.sql, section 4) before this
-- is applied, in case production differs.
--
-- 1. List statuses and categories could be attached to someone else's
--    list. The insert/update policies only checked the row's own user_id,
--    not that the list is yours, so any signed-in person could add a status
--    or category (with any name) that then shows on another person's list,
--    including its public and anonymous views. Fix: the list must be yours.
--    Existing rows are not touched; the precheck counts any mismatched ones.
--
-- 2. (Signed-out restaurant access: NOT changed here. In the repository's
--    schema a signed-out read of restaurants fails outright - one of its
--    policies calls is_moderator(), which anon can't execute - so nothing is
--    exposed. If the production preflight shows otherwise, apply
--    security_conditional_restaurants_signed_out.sql.)
--
-- 3. passport_stamps was readable by anyone signed out, which lists every
--    account id with its sign-up and referral times. Stamps are shown on
--    profiles, which need a sign-in. Fix: signed-in people only, and not
--    across a block.
--
-- 4. is_blocked_pair(a, b) could be called by any signed-in person for any
--    two accounts, revealing whether one blocked the other. Fix: for API
--    callers it answers only about pairs that include the caller. Every
--    policy passes auth.uid() as one side, so no policy changes behaviour;
--    database jobs and the service role still get the real answer.
--
-- No table, column, row, grant, bucket or storage policy is changed beyond
-- this. No transaction statements: the runner supplies the transaction.
-- Safe to run twice. Rollback: security_hardening_cp9_rollback.sql.
-- =====================================================================

-- 1. Statuses and categories: only on your own list.
ALTER POLICY "Users can insert their own list statuses" ON public.custom_list_statuses
  WITH CHECK (auth.uid() = user_id AND public.lv2_owns_list(list_id));
ALTER POLICY "Users can update their own list statuses" ON public.custom_list_statuses
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND public.lv2_owns_list(list_id));
ALTER POLICY "Users can insert their own list types" ON public.custom_list_types
  WITH CHECK (auth.uid() = user_id AND public.lv2_owns_list(list_id));
ALTER POLICY "Users can update their own list types" ON public.custom_list_types
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND public.lv2_owns_list(list_id));

-- 3. Passport stamps: signed-in people only, not across a block.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'passport_stamps'
             AND policyname = 'Anyone can view passport stamps') THEN
    ALTER POLICY "Anyone can view passport stamps" ON public.passport_stamps
      RENAME TO "Signed-in people can view passport stamps";
  END IF;
END $$;
ALTER POLICY "Signed-in people can view passport stamps" ON public.passport_stamps
  TO authenticated
  USING (NOT public.is_blocked_pair(auth.uid(), user_id));

-- 4. Block lookups only about yourself, for API callers.
CREATE OR REPLACE FUNCTION public.is_blocked_pair(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN current_setting('role', true) IN ('anon', 'authenticated')
         AND auth.uid() IS DISTINCT FROM a AND auth.uid() IS DISTINCT FROM b
      THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.blocked_users
      WHERE (blocker_id = a AND blocked_id = b)
         OR (blocker_id = b AND blocked_id = a)
    )
  END;
$$;
