-- Restores the CP9 security policies and function to their previous definitions. Changes no data.
ALTER POLICY "Users can insert their own list statuses" ON public.custom_list_statuses WITH CHECK (auth.uid() = user_id);
ALTER POLICY "Users can update their own list statuses" ON public.custom_list_statuses USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
ALTER POLICY "Users can insert their own list types" ON public.custom_list_types WITH CHECK (auth.uid() = user_id);
ALTER POLICY "Users can update their own list types" ON public.custom_list_types USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'passport_stamps'
             AND policyname = 'Signed-in people can view passport stamps') THEN
    ALTER POLICY "Signed-in people can view passport stamps" ON public.passport_stamps RENAME TO "Anyone can view passport stamps";
  END IF;
END $$;
ALTER POLICY "Anyone can view passport stamps" ON public.passport_stamps TO public USING (true);
CREATE OR REPLACE FUNCTION public.is_blocked_pair(a UUID, b UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_users
    WHERE (blocker_id = a AND blocked_id = b)
       OR (blocker_id = b AND blocked_id = a)
  );
$$;
