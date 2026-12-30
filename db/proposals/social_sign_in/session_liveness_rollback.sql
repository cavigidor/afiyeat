-- Undo session_liveness.sql (CP15). Changes no data.
DO $do$
BEGIN
  IF to_regprocedure('public.complete_account_setup_unchecked(text, text, text, text)') IS NOT NULL THEN
    DROP FUNCTION IF EXISTS public.complete_account_setup(text, text, text, text);
    ALTER FUNCTION public.complete_account_setup_unchecked(text, text, text, text) RENAME TO complete_account_setup;
    REVOKE ALL ON FUNCTION public.complete_account_setup(text, text, text, text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.complete_account_setup(text, text, text, text) TO authenticated;
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.claim_device_token(p_token text, p_platform text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.device_tokens (user_id, token, platform)
  VALUES (auth.uid(), p_token, p_platform)
  ON CONFLICT (token) DO UPDATE
    SET user_id = auth.uid(), platform = p_platform, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.claim_device_token(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_device_token(text, text) TO authenticated;

DROP FUNCTION IF EXISTS public.jwt_session_is_live();
