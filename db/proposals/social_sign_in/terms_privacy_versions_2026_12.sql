-- PROPOSAL, NOT APPLIED. Needs separate owner approval, alongside the remaining social sign-in work
-- (release blocker 1). Reconciles the Terms/Privacy versions an Apple/Google account accepts at setup with
-- the documents the website and app show:
--   Terms of Service  "Last updated December 8, 2026"  -> terms version   2026-12-08 (was 2026-10-07)
--   Privacy Policy    "Last updated December 30, 2026" -> privacy version 2026-12-30 (was 2026-10-07)
-- The app sends the same values (src/lib/socialAuth/config.ts), so the app build or website that carries
-- them and this change must go live together; tests/termsVersions.test.ts keeps the three in step.
-- Changes only the two constants in complete_account_setup_unchecked (step 7a's function, renamed by 7c);
-- the session-checked complete_account_setup wrapper, grants and every other rule are unchanged.
-- Existing terms_acceptances rows stay as recorded. While Apple and Google sign-in stay off, nobody
-- reaches account setup, so applying this has no visible effect until the providers are switched on.
-- Guard: stops unless the live body is exactly step 7a's (md5 730ef5aec33703c9dc4f9dc6e4b125f3; checked read-only 29 Dec 2026).
-- Rollback: terms_privacy_versions_2026_12_rollback.sql.
begin;
do $guard$
begin
  if to_regprocedure('public.complete_account_setup_unchecked(text, text, text, text)') is null then
    raise exception 'stopped: complete_account_setup_unchecked is missing (steps 7a and 7c must be applied first)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.complete_account_setup_unchecked(text, text, text, text)'::regprocedure) <> '730ef5aec33703c9dc4f9dc6e4b125f3' then
    raise exception 'stopped: complete_account_setup_unchecked is not the expected version';
  end if;
end $guard$;

CREATE OR REPLACE FUNCTION public.complete_account_setup_unchecked(
  p_username text,
  p_display_name text,
  p_terms_version text,
  p_privacy_version text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_terms_version   constant text := '2026-12-08';
  c_privacy_version constant text := '2026-12-30';
  v_uid      uuid := auth.uid();
  v_username text := btrim(coalesce(p_username, ''));
  v_display  text := nullif(btrim(coalesce(p_display_name, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_terms_version IS DISTINCT FROM c_terms_version
     OR p_privacy_version IS DISTINCT FROM c_privacy_version THEN
    RAISE EXCEPTION 'terms_version_mismatch' USING ERRCODE = '22023';
  END IF;
  -- Same limits as the email sign-up form and Profile.
  IF char_length(v_username) < 3 OR char_length(v_username) > 20 THEN
    RAISE EXCEPTION 'invalid_username' USING ERRCODE = '22023';
  END IF;
  IF v_display IS NOT NULL AND char_length(v_display) > 50 THEN
    RAISE EXCEPTION 'invalid_display_name' USING ERRCODE = '22023';
  END IF;

  -- A taken username raises unique_violation (23505) here, which undoes the whole call:
  -- no acceptance is recorded without a saved profile.
  UPDATE public.profiles
     SET username = v_username,
         display_name = coalesce(v_display, v_username)
   WHERE user_id = v_uid;
  IF NOT FOUND THEN
    INSERT INTO public.profiles (user_id, username, display_name)
    VALUES (v_uid, v_username, coalesce(v_display, v_username));
  END IF;

  INSERT INTO public.terms_acceptances (user_id, terms_version, privacy_version, method)
  VALUES (v_uid, c_terms_version, c_privacy_version, 'account_setup')
  ON CONFLICT ON CONSTRAINT terms_acceptances_once_per_version DO NOTHING;
END;
$$;

-- Only the session-checked wrapper (step 7c) may call it.
REVOKE ALL ON FUNCTION public.complete_account_setup_unchecked(text, text, text, text) FROM PUBLIC, anon, authenticated;

select md5(prosrc) = '788a8e183f505e4fd332551823e6463c' as is_new_version
  from pg_proc where oid = 'public.complete_account_setup_unchecked(text, text, text, text)'::regprocedure;
commit;
