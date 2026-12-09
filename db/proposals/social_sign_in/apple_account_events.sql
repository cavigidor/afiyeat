-- Sign in with Apple account-change notifications (CP10). PROPOSAL - not applied anywhere hosted.
-- Used only by the apple-account-events Edge Function (service_role). No API role can read or call it.
-- No transaction statements: the runner supplies the transaction. Safe to run twice.
-- Rollback: apple_account_events_rollback.sql.

CREATE TABLE IF NOT EXISTS public.apple_account_events (
  jti text PRIMARY KEY,                       -- Apple's notification id: each is processed once
  event_type text NOT NULL CHECK (event_type IN ('consent-revoked', 'account-deleted', 'email-disabled', 'email-enabled')),
  apple_subject_sha256 text NOT NULL,         -- never the raw Apple subject
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  event_time timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL DEFAULT 'recorded' CHECK (action IN ('recorded', 'sessions_ended', 'no_linked_account'))
);
REVOKE ALL ON public.apple_account_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.apple_account_events TO service_role;
ALTER TABLE public.apple_account_events ENABLE ROW LEVEL SECURITY;  -- no policies: service_role only

CREATE OR REPLACE FUNCTION public.handle_apple_account_event(p_jti text, p_type text, p_sub text, p_event_time timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid;
  v_action text := 'recorded';
  v_inserted boolean;
BEGIN
  IF p_jti IS NULL OR p_sub IS NULL OR p_type IS NULL THEN
    RAISE EXCEPTION 'invalid_event' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.apple_account_events (jti, event_type, apple_subject_sha256, event_time)
  VALUES (p_jti, p_type, encode(sha256(convert_to(p_sub, 'UTF8')), 'hex'), p_event_time)
  ON CONFLICT (jti) DO NOTHING
  RETURNING true INTO v_inserted;
  IF v_inserted IS NULL THEN
    RETURN jsonb_build_object('duplicate', true);
  END IF;

  SELECT i.user_id INTO v_user
    FROM auth.identities i
   WHERE i.provider = 'apple' AND (i.provider_id = p_sub OR i.identity_data ->> 'sub' = p_sub)
   LIMIT 1;

  IF v_user IS NULL THEN
    v_action := CASE WHEN p_type IN ('consent-revoked', 'account-deleted') THEN 'no_linked_account' ELSE 'recorded' END;
  ELSIF p_type IN ('consent-revoked', 'account-deleted') THEN
    -- Back to signed out everywhere, and no more pushes to this account's phones.
    DELETE FROM public.device_tokens WHERE user_id = v_user;
    IF to_regclass('auth.refresh_tokens') IS NOT NULL THEN
      EXECUTE 'DELETE FROM auth.refresh_tokens WHERE user_id = $1' USING v_user::text;
    END IF;
    IF to_regclass('auth.sessions') IS NOT NULL THEN
      EXECUTE 'DELETE FROM auth.sessions WHERE user_id = $1' USING v_user;
    END IF;
    v_action := 'sessions_ended';
  END IF;

  UPDATE public.apple_account_events SET user_id = v_user, action = v_action WHERE jti = p_jti;
  RETURN jsonb_build_object('duplicate', false, 'action', v_action, 'linked', v_user IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.handle_apple_account_event(text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_apple_account_event(text, text, text, timestamptz) TO service_role;
