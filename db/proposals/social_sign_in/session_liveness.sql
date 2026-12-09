-- Ended sessions can't register devices or finish account setup (CP15). PROPOSAL - not applied.
--
-- Why: when a session is ended (sign-out everywhere, an Apple revocation via
-- apple_account_events.sql, or an admin action), its refresh token stops working at once, but an
-- access token already issued stays valid until it expires (the project's JWT expiry, 1 hour by
-- default). GoTrue's endpoints check that the token's session still exists; database calls don't.
-- These two account-level operations now do:
--   * claim_device_token   - so a revoked session can't put a phone back on the push list
--   * complete_account_setup - so it can't record Terms acceptance (only if that function exists)
-- Everything else a still-valid token can do lasts at most until the token expires; that limit is
-- documented rather than changed (the alternative is rebuilding authentication).
--
-- Tokens without a session id (service role, older tokens) are unaffected.
-- Apply after social_sign_in_account_safety.sql. No transaction statements; safe to run twice.
-- Rollback: session_liveness_rollback.sql.

CREATE OR REPLACE FUNCTION public.jwt_session_is_live()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_claims jsonb := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb;
  v_sid text := NULLIF(v_claims ->> 'session_id', '');
  v_live boolean;
BEGIN
  IF v_sid IS NULL OR to_regclass('auth.sessions') IS NULL THEN
    RETURN true;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id::text = $1 AND (s.not_after IS NULL OR s.not_after > now()))'
    INTO v_live USING v_sid;
  RETURN v_live;
END;
$$;
REVOKE ALL ON FUNCTION public.jwt_session_is_live() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jwt_session_is_live() TO authenticated, service_role;

-- Same body as the live function (20260814221733), plus the two checks.
CREATE OR REPLACE FUNCTION public.claim_device_token(p_token text, p_platform text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.jwt_session_is_live() THEN
    RAISE EXCEPTION 'session_ended' USING ERRCODE = '28000';
  END IF;
  INSERT INTO public.device_tokens (user_id, token, platform)
  VALUES (auth.uid(), p_token, p_platform)
  ON CONFLICT (token) DO UPDATE
    SET user_id = auth.uid(), platform = p_platform, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.claim_device_token(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_device_token(text, text) TO authenticated;

-- complete_account_setup: wrap the existing function rather than copy it, so its rules stay in one place.
DO $do$
BEGIN
  IF to_regprocedure('public.complete_account_setup(text, text, text, text)') IS NOT NULL
     AND to_regprocedure('public.complete_account_setup_unchecked(text, text, text, text)') IS NULL THEN
    ALTER FUNCTION public.complete_account_setup(text, text, text, text) RENAME TO complete_account_setup_unchecked;
    REVOKE ALL ON FUNCTION public.complete_account_setup_unchecked(text, text, text, text) FROM PUBLIC, anon, authenticated;
  END IF;
END
$do$;

DO $do$
BEGIN
  IF to_regprocedure('public.complete_account_setup_unchecked(text, text, text, text)') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.complete_account_setup(
        p_username text, p_display_name text, p_terms_version text, p_privacy_version text)
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      BEGIN
        IF auth.uid() IS NULL OR NOT public.jwt_session_is_live() THEN
          RAISE EXCEPTION 'session_ended' USING ERRCODE = '28000';
        END IF;
        PERFORM public.complete_account_setup_unchecked(p_username, p_display_name, p_terms_version, p_privacy_version);
      END;
      $body$;
    $f$;
    REVOKE ALL ON FUNCTION public.complete_account_setup(text, text, text, text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.complete_account_setup(text, text, text, text) TO authenticated;
  END IF;
END
$do$;
