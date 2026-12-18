-- =====================================================================
-- CP26 geographic backfill (PROPOSAL - not part of the Path A release
-- package; not applied anywhere hosted). Independently reviewable.
--
-- What it is for: after the PM and the owner approve a dry-run report
-- (scripts/geo/backfill-dry-run.ts) and its account scope, an operator
-- applies the approved high-confidence proposals - and only those - to
-- the fields that already exist:
--   My Restaurants Cuisine   restaurant_owner_values.values.c_cuisine
--   list item details        custom_list_item_owner_values.values
--                            (c_cuisine, c_origin, c_region, c_country)
-- No new user-facing field, table or API.
--
-- Guarantees, enforced here rather than by the operator:
--   * a value someone set is never replaced (only empty fields are
--     filled), and only where the list already has that field and it
--     is not hidden;
--   * each item's field is processed once, ever (a re-run skips it);
--   * every change is recorded, so a run can be reverted; reverting
--     removes only values still exactly as written - anything the person
--     has since changed is theirs and stays;
--   * nothing is reachable through the API: a private schema, no grants
--     to anon or authenticated; the operator runs it as postgres.
-- Safe to run twice. Rollback: cp26_geo_backfill_rollback.sql (after
-- reverting any applied run).
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS afiyeat_geo;
REVOKE ALL ON SCHEMA afiyeat_geo FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON SCHEMA afiyeat_geo FROM anon, authenticated'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS afiyeat_geo.backfill_runs (
  id             uuid PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  classifier     text NOT NULL CHECK (char_length(classifier) BETWEEN 1 AND 40),
  approved_scope text NOT NULL CHECK (char_length(approved_scope) BETWEEN 1 AND 200),
  approved_by    text NOT NULL CHECK (char_length(approved_by) BETWEEN 1 AND 200)
);

CREATE TABLE IF NOT EXISTS afiyeat_geo.backfill_changes (
  run_id      uuid NOT NULL REFERENCES afiyeat_geo.backfill_runs (id),
  item_kind   text NOT NULL CHECK (item_kind IN ('list_item', 'restaurant')),
  item_id     uuid NOT NULL,
  user_id     uuid,
  field_key   text NOT NULL CHECK (field_key IN ('c_cuisine', 'c_origin', 'c_region', 'c_country')),
  value       text NOT NULL CHECK (char_length(btrim(value)) BETWEEN 1 AND 200),
  outcome     text NOT NULL CHECK (outcome IN ('applied', 'has_value', 'no_field', 'missing', 'reverted', 'kept_changed')),
  changed_at  timestamptz NOT NULL DEFAULT now(),
  -- Each item's field is processed once, ever.
  PRIMARY KEY (item_kind, item_id, field_key)
);
CREATE INDEX IF NOT EXISTS backfill_changes_run_idx ON afiyeat_geo.backfill_changes (run_id);

ALTER TABLE afiyeat_geo.backfill_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE afiyeat_geo.backfill_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON afiyeat_geo.backfill_runs, afiyeat_geo.backfill_changes FROM PUBLIC;

-- Fill one empty field of one item, and record what happened.
CREATE OR REPLACE FUNCTION afiyeat_geo.apply_change(p_run uuid, p_kind text, p_item uuid, p_key text, p_value text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid; v_list uuid; v_vals jsonb; v_defs jsonb; v_outcome text; v_value text := btrim(p_value);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM afiyeat_geo.backfill_runs WHERE id = p_run) THEN
    RAISE EXCEPTION 'unknown backfill run %', p_run;
  END IF;
  IF EXISTS (SELECT 1 FROM afiyeat_geo.backfill_changes WHERE item_kind = p_kind AND item_id = p_item AND field_key = p_key) THEN
    RETURN 'already_processed';
  END IF;
  IF p_kind = 'restaurant' THEN
    IF p_key <> 'c_cuisine' OR char_length(v_value) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'restaurant cuisine only, 1-60 characters'; END IF;
    SELECT r.user_id INTO v_user FROM public.restaurants r WHERE r.id = p_item;
    IF v_user IS NULL THEN
      v_outcome := 'missing';
    ELSE
      SELECT o."values" INTO v_vals FROM public.restaurant_owner_values o WHERE o.restaurant_id = p_item FOR UPDATE;
      IF COALESCE(btrim(v_vals ->> 'c_cuisine'), '') <> '' THEN
        v_outcome := 'has_value';
      ELSE
        INSERT INTO public.restaurant_owner_values (restaurant_id, user_id, "values")
        VALUES (p_item, v_user, jsonb_build_object('c_cuisine', v_value))
        ON CONFLICT (restaurant_id) DO UPDATE SET "values" = public.restaurant_owner_values."values" || jsonb_build_object('c_cuisine', v_value);
        v_outcome := 'applied';
      END IF;
    END IF;
  ELSIF p_kind = 'list_item' THEN
    SELECT i.user_id, i.list_id INTO v_user, v_list FROM public.custom_list_items i WHERE i.id = p_item;
    IF v_user IS NULL THEN
      v_outcome := 'missing';
    ELSE
      SELECT s.fields INTO v_defs FROM public.custom_list_owner_settings s WHERE s.list_id = v_list;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(v_defs, '[]'::jsonb)) d WHERE d ->> 'key' = p_key AND d ->> 'type' = 'text'
                       AND COALESCE(d ->> 'hidden', 'false') <> 'true') THEN
        v_outcome := 'no_field';
      ELSE
        SELECT o."values" INTO v_vals FROM public.custom_list_item_owner_values o WHERE o.item_id = p_item FOR UPDATE;
        IF COALESCE(btrim(v_vals ->> p_key), '') <> '' THEN
          v_outcome := 'has_value';
        ELSE
          INSERT INTO public.custom_list_item_owner_values (item_id, list_id, user_id, "values")
          VALUES (p_item, v_list, v_user, jsonb_build_object(p_key, v_value))
          ON CONFLICT (item_id) DO UPDATE SET "values" = public.custom_list_item_owner_values."values" || jsonb_build_object(p_key, v_value);
          v_outcome := 'applied';
        END IF;
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'unknown item kind %', p_kind;
  END IF;
  INSERT INTO afiyeat_geo.backfill_changes (run_id, item_kind, item_id, user_id, field_key, value, outcome)
  VALUES (p_run, p_kind, p_item, v_user, p_key, v_value, v_outcome);
  RETURN v_outcome;
END $$;

-- Undo a run: remove each value it wrote that is still exactly as written.
CREATE OR REPLACE FUNCTION afiyeat_geo.revert_run(p_run uuid)
RETURNS TABLE (reverted integer, kept_changed integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c record; v_now text; n_rev integer := 0; n_kept integer := 0;
BEGIN
  FOR c IN SELECT * FROM afiyeat_geo.backfill_changes WHERE run_id = p_run AND outcome = 'applied' FOR UPDATE LOOP
    IF c.item_kind = 'restaurant' THEN
      SELECT o."values" ->> c.field_key INTO v_now FROM public.restaurant_owner_values o WHERE o.restaurant_id = c.item_id FOR UPDATE;
      IF v_now IS NOT DISTINCT FROM c.value THEN
        UPDATE public.restaurant_owner_values SET "values" = "values" - c.field_key WHERE restaurant_id = c.item_id;
        DELETE FROM public.restaurant_owner_values WHERE restaurant_id = c.item_id AND "values" = '{}'::jsonb;
      END IF;
    ELSE
      SELECT o."values" ->> c.field_key INTO v_now FROM public.custom_list_item_owner_values o WHERE o.item_id = c.item_id FOR UPDATE;
      IF v_now IS NOT DISTINCT FROM c.value THEN
        UPDATE public.custom_list_item_owner_values SET "values" = "values" - c.field_key WHERE item_id = c.item_id;
      END IF;
    END IF;
    IF v_now IS NOT DISTINCT FROM c.value THEN
      UPDATE afiyeat_geo.backfill_changes SET outcome = 'reverted', changed_at = now()
       WHERE item_kind = c.item_kind AND item_id = c.item_id AND field_key = c.field_key;
      n_rev := n_rev + 1;
    ELSE
      UPDATE afiyeat_geo.backfill_changes SET outcome = 'kept_changed', changed_at = now()
       WHERE item_kind = c.item_kind AND item_id = c.item_id AND field_key = c.field_key;
      n_kept := n_kept + 1;
    END IF;
  END LOOP;
  RETURN QUERY SELECT n_rev, n_kept;
END $$;

REVOKE ALL ON FUNCTION afiyeat_geo.apply_change(uuid, text, uuid, text, text), afiyeat_geo.revert_run(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION afiyeat_geo.apply_change(uuid, text, uuid, text, text), afiyeat_geo.revert_run(uuid) FROM anon, authenticated';
  END IF;
END $$;
