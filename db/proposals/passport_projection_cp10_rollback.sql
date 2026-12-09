-- Back to CP9's rule (signed-in people, not across a block). Changes no data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'passport_stamps'
             AND policyname = 'People can view their own passport stamps') THEN
    ALTER POLICY "People can view their own passport stamps" ON public.passport_stamps
      RENAME TO "Signed-in people can view passport stamps";
  END IF;
END $$;
ALTER POLICY "Signed-in people can view passport stamps" ON public.passport_stamps
  TO authenticated
  USING (NOT public.is_blocked_pair(auth.uid(), user_id));
DROP FUNCTION IF EXISTS public.passport_referral_count(uuid);
