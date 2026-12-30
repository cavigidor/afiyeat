-- PROPOSAL, NOT APPLIED. Needs separate owner approval.
-- Gives send-push 15 s instead of pg_net's 5 s default when notify_user calls it (every social push and
-- every daily push goes through notify_user). Nothing else changes: same signature, owner, SECURITY
-- DEFINER, search_path, secret lookup, URL, headers and body. Run only if the controlled delivery test
-- (DELIVERY_TEST_PLAN.md) shows the 5 s timeout, or if the owner wants the margin anyway.
-- Guard: stops unless the live function body is exactly the reviewed one (md5 842d83c3cf260dd188f111f8e058cb8a,
-- supabase/migrations/20260714030410_...sql). Afterwards the body md5 is 8246fcb99a2d9ecf11806748d7bf6374.
-- Rollback: NOTIFY_USER_TIMEOUT_ROLLBACK.sql (restores the exact previous body).
begin;
do $guard$
begin
  if (select md5(p.prosrc) from pg_proc p where p.proname = 'notify_user' and p.pronamespace = 'public'::regnamespace) <> '842d83c3cf260dd188f111f8e058cb8a' then
    raise exception 'stopped: public.notify_user is not the reviewed version';
  end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.notify_user(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
BEGIN
  SELECT value INTO v_secret FROM private.secrets WHERE name = 'internal_push_secret';

  IF v_secret IS NULL THEN
    RAISE WARNING 'notify_user: private.secrets.internal_push_secret not set, skipping push to %', p_user_id;
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://dmlkjpjubneqhbqoxlct.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-internal-secret', v_secret
    ),
    body := jsonb_build_object(
      'user_id', p_user_id,
      'title', p_title,
      'body', p_body,
      'data', p_data
    ),
    timeout_milliseconds := 15000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_user(uuid, text, text, jsonb) FROM anon, authenticated, public;
select md5(prosrc) = '8246fcb99a2d9ecf11806748d7bf6374' as body_is_new_version from pg_proc where proname = 'notify_user' and pronamespace = 'public'::regnamespace;
commit;
