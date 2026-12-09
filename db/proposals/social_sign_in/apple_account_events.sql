-- Sign in with Apple account-change notifications (CP10, revised CP15). PROPOSAL - not applied anywhere hosted.
--
-- CP15 review:
--   * Ordering: Apple may deliver late or out of order. A revocation only ends sessions, refresh
--     tokens and device registrations that already existed at the event's time; if the person
--     signed in with Apple again after it (identity last_sign_in_at later than the event), the
--     event is recorded as 'stale_ignored' and nothing is ended.
--   * Access tokens: deleting sessions stops refresh at once, but an access token already issued
--     stays cryptographically valid until it expires (the project's JWT expiry, 1 hour by
--     default). GoTrue's own endpoints (getUser, linking, account deletion) refuse a token whose
--     session is gone; database calls don't check that by themselves, which is why
--     session_liveness.sql makes device registration and account setup check it.
--   * Other sign-in methods and account data are never touched.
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
  action text NOT NULL DEFAULT 'recorded' CHECK (action IN ('recorded', 'sessions_ended', 'no_linked_account', 'stale_ignored'))
);
ALTER TABLE public.apple_account_events DROP CONSTRAINT IF EXISTS apple_account_events_action_check;
ALTER TABLE public.apple_account_events ADD CONSTRAINT apple_account_events_action_check
  CHECK (action IN ('recorded', 'sessions_ended', 'no_linked_account', 'stale_ignored'));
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
  v_signed_in timestamptz;
  v_at timestamptz := COALESCE(p_event_time, now());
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

  EXECUTE $q$
    SELECT i.user_id, GREATEST(i.last_sign_in_at, i.created_at)
      FROM auth.identities i
     WHERE i.provider = 'apple' AND (i.provider_id = $1 OR i.identity_data ->> 'sub' = $1)
     ORDER BY GREATEST(i.last_sign_in_at, i.created_at) DESC NULLS LAST
     LIMIT 1 $q$
    INTO v_user, v_signed_in
    USING p_sub;

  IF v_user IS NULL THEN
    v_action := CASE WHEN p_type IN ('consent-revoked', 'account-deleted') THEN 'no_linked_account' ELSE 'recorded' END;
  ELSIF p_type IN ('consent-revoked', 'account-deleted') THEN
    IF v_signed_in IS NOT NULL AND v_signed_in > v_at THEN
      -- Signed in with Apple again after this (late) event: the new authorization stands.
      v_action := 'stale_ignored';
    ELSE
      -- Back to signed out on what existed at the event's time; no more pushes there.
      DELETE FROM public.device_tokens
       WHERE user_id = v_user AND COALESCE(updated_at, created_at) <= v_at;
      IF to_regclass('auth.refresh_tokens') IS NOT NULL THEN
        EXECUTE 'DELETE FROM auth.refresh_tokens WHERE user_id = $1 AND created_at <= $2' USING v_user::text, v_at;
      END IF;
      IF to_regclass('auth.sessions') IS NOT NULL THEN
        EXECUTE 'DELETE FROM auth.refresh_tokens WHERE session_id IN (SELECT id FROM auth.sessions WHERE user_id = $1 AND created_at <= $2)' USING v_user, v_at;
        EXECUTE 'DELETE FROM auth.sessions WHERE user_id = $1 AND created_at <= $2' USING v_user, v_at;
      END IF;
      v_action := 'sessions_ended';
    END IF;
  END IF;
  -- email-disabled / email-enabled: recorded only. Afiyeat sends no marketing email; while a
  -- relay address is disabled, Apple drops password-reset and sign-in emails to it, so that
  -- person signs in with Apple (or another connected method) instead. Nothing to change here.

  UPDATE public.apple_account_events SET user_id = v_user, action = v_action WHERE jti = p_jti;
  RETURN jsonb_build_object('duplicate', false, 'action', v_action, 'linked', v_user IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.handle_apple_account_event(text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_apple_account_event(text, text, text, timestamptz) TO service_role;
