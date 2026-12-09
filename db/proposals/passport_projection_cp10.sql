-- =====================================================================
-- Passport stamps: a restricted projection (CP10). PROPOSAL - not applied.
--
-- CP9 limited passport_stamps to signed-in people (and not across a
-- block), but each row still showed another person's raw stamp ids,
-- referral ids and timestamps. The only thing the app shows about someone
-- else's passport is how many friends they brought in (the badge on a
-- profile). So:
--   * Direct reads: your own stamps only.
--   * passport_referral_count(user): just that number, for signed-in
--     callers, not across a block. No ids or times leave the database.
-- Stamps are written only by claim_referral() / the welcome stamp
-- (SECURITY DEFINER), which this doesn't affect.
--
-- Works whether or not security_hardening_cp9.sql was applied first (it
-- handles either policy name). No transaction statements; safe to run
-- twice. Rollback: passport_projection_cp10_rollback.sql (back to CP9's
-- signed-in rule).
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'passport_stamps'
             AND policyname = 'Anyone can view passport stamps') THEN
    ALTER POLICY "Anyone can view passport stamps" ON public.passport_stamps
      RENAME TO "People can view their own passport stamps";
  ELSIF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'passport_stamps'
             AND policyname = 'Signed-in people can view passport stamps') THEN
    ALTER POLICY "Signed-in people can view passport stamps" ON public.passport_stamps
      RENAME TO "People can view their own passport stamps";
  END IF;
END $$;
ALTER POLICY "People can view their own passport stamps" ON public.passport_stamps
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.passport_referral_count(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN 0
    WHEN auth.uid() <> p_user_id AND EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = p_user_id)
         OR (b.blocker_id = p_user_id AND b.blocked_id = auth.uid())
    ) THEN 0
    ELSE (SELECT count(*)::integer FROM public.passport_stamps s
          WHERE s.user_id = p_user_id AND s.kind = 'referral')
  END;
$$;

REVOKE ALL ON FUNCTION public.passport_referral_count(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.passport_referral_count(uuid) TO authenticated, service_role;
