-- =====================================================================
-- 9d.1  Guest browsing request limits and operator switch.
-- PROPOSAL - not applied anywhere hosted. Apply immediately after
-- guest_browsing.sql (9d), in the same window.
--
-- Why: the Data API has no per-client rate limit (Supabase limits Auth
-- endpoints only), and the six signed-out guest functions are callable by
-- anyone holding the public key. Every owner starts opted out, so nothing
-- private is exposed - the risk is load and cost from repeated calls.
--
-- What it does:
--   - Each of the six public guest_* entry points first calls
--     afiyeat_guest.take_guest_request(), then returns exactly what 9d
--     returned (same signatures, same grants, same private *_impl bodies).
--   - Signed-out callers (role anon) are counted per minute, per client
--     address and across all clients. Over either limit the request fails
--     with HTTP 429 (PostgREST PT429) and nothing is read. A request that is
--     refused is not counted (the refusal rolls its own increment back), so
--     a client that stops for a minute is served again.
--   - Signed-in callers are not counted (they are identifiable and already
--     limited by Auth); direct database sessions are not counted.
--   - One operator switch pauses all six functions for everyone with HTTP
--     503 (PT503) without changing grants:
--       UPDATE afiyeat_guest.request_limits SET enabled = false, updated_at = now();
--     and resumes them with enabled = true. Limits are adjustable the same way.
--
-- Client address: cf-connecting-ip when the platform passes it (set by the
-- edge, not spoofable), otherwise the first X-Forwarded-For entry. Only a
-- hash of it is stored, with the header that supplied it, for at most about
-- ten minutes. If only X-Forwarded-For is available a caller can vary it;
-- the all-clients limit still bounds total load in that case.
--
-- To make PostgREST run them in a writable transaction the six entry points
-- become VOLATILE. The app calls them with POST (supabase.rpc default), which
-- is unaffected; GET calls to these functions would no longer be accepted.
--
-- No transaction statements: the migration runner supplies the transaction.
-- Safe to run twice. Rollback: guest_browsing_rate_limit_rollback.sql.
-- =====================================================================

DO $$
BEGIN
  IF to_regprocedure('afiyeat_guest.collections_impl(text, integer, integer)') IS NULL THEN
    RAISE EXCEPTION 'Apply guest_browsing.sql (9d) first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Settings (one row) and per-minute counters, private to afiyeat_guest
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS afiyeat_guest.request_limits (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  per_client_per_minute integer NOT NULL DEFAULT 120 CHECK (per_client_per_minute BETWEEN 1 AND 100000),
  all_clients_per_minute integer NOT NULL DEFAULT 3000 CHECK (all_clients_per_minute BETWEEN 1 AND 1000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO afiyeat_guest.request_limits (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS afiyeat_guest.request_counts (
  client_key text NOT NULL,
  key_source text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (client_key, window_start)
);
REVOKE ALL ON afiyeat_guest.request_limits, afiyeat_guest.request_counts FROM PUBLIC, anon, authenticated;
ALTER TABLE afiyeat_guest.request_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE afiyeat_guest.request_counts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- 2. The gate
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION afiyeat_guest.take_guest_request()
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enabled boolean;
  v_per_client integer;
  v_all integer;
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_role text;
  v_ip text;
  v_source text;
  v_window timestamptz := date_trunc('minute', now());
  v_hits integer;
BEGIN
  SELECT enabled, per_client_per_minute, all_clients_per_minute
    INTO v_enabled, v_per_client, v_all
    FROM afiyeat_guest.request_limits WHERE id;
  IF v_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Browsing without an account is paused. Please try again later.'
      USING ERRCODE = 'PT503', HINT = 'guest_browsing_paused';
  END IF;

  v_role := CASE WHEN v_claims IS NULL THEN NULL ELSE v_claims::jsonb ->> 'role' END;
  IF v_role IS DISTINCT FROM 'anon' THEN
    RETURN;
  END IF;

  v_ip := nullif(btrim(v_headers ->> 'cf-connecting-ip'), '');
  v_source := 'cf-connecting-ip';
  IF v_ip IS NULL THEN
    v_ip := nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
    v_source := 'x-forwarded-for';
  END IF;
  IF v_ip IS NULL THEN
    v_ip := 'unknown';
    v_source := 'none';
  END IF;

  -- Per client first, so a refused client does not use up the shared allowance.
  INSERT INTO afiyeat_guest.request_counts AS c (client_key, key_source, window_start, hits)
  VALUES (md5('afiyeat-guest:' || v_ip), v_source, v_window, 1)
  ON CONFLICT (client_key, window_start) DO UPDATE SET hits = c.hits + 1
  RETURNING hits INTO v_hits;
  IF v_hits > v_per_client THEN
    RAISE EXCEPTION 'Too many requests. Please wait a minute and try again.'
      USING ERRCODE = 'PT429', HINT = 'guest_rate_limited';
  END IF;

  INSERT INTO afiyeat_guest.request_counts AS c (client_key, key_source, window_start, hits)
  VALUES ('all', 'all', v_window, 1)
  ON CONFLICT (client_key, window_start) DO UPDATE SET hits = c.hits + 1
  RETURNING hits INTO v_hits;
  IF v_hits > v_all THEN
    RAISE EXCEPTION 'Too many requests. Please wait a minute and try again.'
      USING ERRCODE = 'PT429', HINT = 'guest_rate_limited';
  END IF;

  IF random() < 0.02 THEN
    DELETE FROM afiyeat_guest.request_counts WHERE window_start < now() - interval '10 minutes';
  END IF;
END
$$;

REVOKE ALL ON FUNCTION afiyeat_guest.take_guest_request() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION afiyeat_guest.take_guest_request() TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Entry points: same signatures and grants, gate first
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_collections(p_preset text DEFAULT NULL, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE (list_id uuid, title text, description text, preset_key text, city text, cover text, item_count integer)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN QUERY SELECT * FROM afiyeat_guest.collections_impl(p_preset, p_limit, p_offset); END $$;

CREATE OR REPLACE FUNCTION public.guest_collection_presets()
RETURNS TABLE (preset_key text, collection_count integer)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN QUERY SELECT * FROM afiyeat_guest.collection_presets_impl(); END $$;

CREATE OR REPLACE FUNCTION public.guest_collection(p_list_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN afiyeat_guest.collection_impl(p_list_id, p_limit, p_offset); END $$;

CREATE OR REPLACE FUNCTION public.guest_search_profiles(p_query text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE (user_id uuid, username text, display_name text, avatar_emoji text, avatar_color text)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN QUERY SELECT * FROM afiyeat_guest.search_profiles_impl(p_query, p_limit, p_offset); END $$;

CREATE OR REPLACE FUNCTION public.guest_profile(p_user_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN afiyeat_guest.profile_impl(p_user_id, p_limit, p_offset); END $$;

CREATE OR REPLACE FUNCTION public.guest_list(p_user_id uuid, p_list_id uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN PERFORM afiyeat_guest.take_guest_request(); RETURN afiyeat_guest.list_impl(p_user_id, p_list_id, p_limit, p_offset); END $$;

-- Grants are unchanged by CREATE OR REPLACE; restated so a re-run is exact.
REVOKE ALL ON FUNCTION public.guest_collections(text, integer, integer),
                       public.guest_collection_presets(),
                       public.guest_collection(uuid, integer, integer),
                       public.guest_search_profiles(text, integer, integer),
                       public.guest_profile(uuid, integer, integer),
                       public.guest_list(uuid, uuid, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_collections(text, integer, integer),
                          public.guest_collection_presets(),
                          public.guest_collection(uuid, integer, integer),
                          public.guest_search_profiles(text, integer, integer),
                          public.guest_profile(uuid, integer, integer),
                          public.guest_list(uuid, uuid, integer, integer)
  TO anon, authenticated;
