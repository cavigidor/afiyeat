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
--     is not hidden - checked again atomically at the moment of writing,
--     so a value saved concurrently by the person always wins;
--   * proposals are only applied to the items as they were classified:
--     if an item was renamed, or its details were saved after the
--     snapshot the dry run read (even to clear the field on purpose),
--     it is skipped as 'stale' and nothing is written;
--   * each item's field is processed once, ever (a re-run skips it);
--   * every change is recorded with the row version it produced, so a
--     run can be reverted; reverting removes a value only if the row is
--     untouched since the backfill wrote it - anything the person saved
--     afterwards (including choosing the same value) is theirs and stays;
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
  approved_by    text NOT NULL CHECK (char_length(approved_by) BETWEEN 1 AND 200),
  -- When the data the dry run classified was captured (the backup or export time).
  snapshot_at    timestamptz NOT NULL CHECK (snapshot_at <= created_at)
);

CREATE TABLE IF NOT EXISTS afiyeat_geo.backfill_changes (
  run_id      uuid NOT NULL REFERENCES afiyeat_geo.backfill_runs (id),
  item_kind   text NOT NULL CHECK (item_kind IN ('list_item', 'restaurant')),
  item_id     uuid NOT NULL,
  user_id     uuid,
  field_key   text NOT NULL CHECK (field_key IN ('c_cuisine', 'c_origin', 'c_region', 'c_country')),
  value       text NOT NULL CHECK (char_length(btrim(value)) BETWEEN 1 AND 200),
  outcome     text NOT NULL CHECK (outcome IN ('applied', 'has_value', 'no_field', 'missing', 'stale', 'reverted', 'kept_changed')),
  -- The row version (xmin) the write produced: a later save by anyone changes it.
  row_version text,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  -- Each item's field is processed once, ever.
  PRIMARY KEY (item_kind, item_id, field_key)
);
CREATE INDEX IF NOT EXISTS backfill_changes_run_idx ON afiyeat_geo.backfill_changes (run_id);

ALTER TABLE afiyeat_geo.backfill_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE afiyeat_geo.backfill_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON afiyeat_geo.backfill_runs, afiyeat_geo.backfill_changes FROM PUBLIC;

-- Fill one empty field of one item, and record what happened. p_name_md5 is md5() of the item's name as
-- the dry run read it: a renamed item was classified from a name it no longer has, so it is skipped.
CREATE OR REPLACE FUNCTION afiyeat_geo.apply_change(p_run uuid, p_kind text, p_item uuid, p_key text, p_value text, p_name_md5 text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid; v_list uuid; v_name text; v_vals jsonb; v_touched timestamptz; v_defs jsonb; v_outcome text;
  v_ver text; v_cur text; v_ours boolean := false; v_value text := btrim(p_value); v_snapshot timestamptz;
BEGIN
  SELECT r.snapshot_at INTO v_snapshot FROM afiyeat_geo.backfill_runs r WHERE r.id = p_run;
  IF v_snapshot IS NULL THEN
    RAISE EXCEPTION 'unknown backfill run %', p_run;
  END IF;
  IF p_name_md5 IS NULL OR p_name_md5 !~ '^[0-9a-f]{32}$' THEN RAISE EXCEPTION 'name fingerprint required'; END IF;
  IF EXISTS (SELECT 1 FROM afiyeat_geo.backfill_changes WHERE item_kind = p_kind AND item_id = p_item AND field_key = p_key) THEN
    RETURN 'already_processed';
  END IF;
  IF p_kind = 'restaurant' THEN
    IF p_key <> 'c_cuisine' OR char_length(v_value) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'restaurant cuisine only, 1-60 characters'; END IF;
    -- Locks the place, so it can't be renamed or deleted while this runs.
    SELECT r.user_id, r.name INTO v_user, v_name FROM public.restaurants r WHERE r.id = p_item FOR UPDATE;
    IF v_user IS NULL THEN
      v_outcome := 'missing';
    ELSIF md5(v_name) <> p_name_md5 THEN
      v_outcome := 'stale';
    ELSE
      SELECT o."values", o.updated_at, o.xmin::text INTO v_vals, v_touched, v_cur FROM public.restaurant_owner_values o WHERE o.restaurant_id = p_item FOR UPDATE;
      -- Last written by this backfill (another field of the same item): not a change by the person.
      v_ours := v_cur IS NOT NULL AND EXISTS (SELECT 1 FROM afiyeat_geo.backfill_changes c
                  WHERE c.item_kind = p_kind AND c.item_id = p_item AND c.outcome = 'applied' AND c.row_version = v_cur);
      IF COALESCE(btrim(v_vals ->> 'c_cuisine'), '') <> '' THEN
        v_outcome := 'has_value';
      ELSIF v_touched > v_snapshot AND NOT v_ours THEN
        v_outcome := 'stale'; -- saved after the snapshot (perhaps cleared on purpose): not ours to fill
      ELSE
        -- Atomic: if the person saved a row in the meantime, the condition is checked on their row.
        INSERT INTO public.restaurant_owner_values AS o (restaurant_id, user_id, "values")
        VALUES (p_item, v_user, jsonb_build_object('c_cuisine', v_value))
        ON CONFLICT (restaurant_id) DO UPDATE SET "values" = o."values" || jsonb_build_object('c_cuisine', v_value)
          WHERE COALESCE(btrim(o."values" ->> 'c_cuisine'), '') = '' AND (o.updated_at <= v_snapshot OR v_ours)
        RETURNING o.xmin::text INTO v_ver;
        v_outcome := CASE WHEN v_ver IS NULL THEN 'has_value' ELSE 'applied' END;
      END IF;
    END IF;
  ELSIF p_kind = 'list_item' THEN
    SELECT i.user_id, i.list_id, i.name INTO v_user, v_list, v_name FROM public.custom_list_items i WHERE i.id = p_item FOR UPDATE;
    IF v_user IS NULL THEN
      v_outcome := 'missing';
    ELSIF md5(v_name) <> p_name_md5 THEN
      v_outcome := 'stale';
    ELSE
      SELECT s.fields INTO v_defs FROM public.custom_list_owner_settings s WHERE s.list_id = v_list FOR SHARE;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(v_defs, '[]'::jsonb)) d WHERE d ->> 'key' = p_key AND d ->> 'type' = 'text'
                       AND COALESCE(d ->> 'hidden', 'false') <> 'true') THEN
        v_outcome := 'no_field';
      ELSE
        SELECT o."values", o.updated_at, o.xmin::text INTO v_vals, v_touched, v_cur FROM public.custom_list_item_owner_values o WHERE o.item_id = p_item FOR UPDATE;
      -- Last written by this backfill (another field of the same item): not a change by the person.
      v_ours := v_cur IS NOT NULL AND EXISTS (SELECT 1 FROM afiyeat_geo.backfill_changes c
                  WHERE c.item_kind = p_kind AND c.item_id = p_item AND c.outcome = 'applied' AND c.row_version = v_cur);
        IF COALESCE(btrim(v_vals ->> p_key), '') <> '' THEN
          v_outcome := 'has_value';
        ELSIF v_touched > v_snapshot AND NOT v_ours THEN
          v_outcome := 'stale';
        ELSE
          INSERT INTO public.custom_list_item_owner_values AS o (item_id, list_id, user_id, "values")
          VALUES (p_item, v_list, v_user, jsonb_build_object(p_key, v_value))
          ON CONFLICT (item_id) DO UPDATE SET "values" = o."values" || jsonb_build_object(p_key, v_value)
            WHERE COALESCE(btrim(o."values" ->> p_key), '') = '' AND (o.updated_at <= v_snapshot OR v_ours)
          RETURNING o.xmin::text INTO v_ver;
          v_outcome := CASE WHEN v_ver IS NULL THEN 'has_value' ELSE 'applied' END;
        END IF;
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'unknown item kind %', p_kind;
  END IF;
  IF v_ver IS NOT NULL THEN
    -- An earlier field of the same item written in this transaction now has this row version too.
    UPDATE afiyeat_geo.backfill_changes SET row_version = v_ver WHERE item_kind = p_kind AND item_id = p_item AND outcome = 'applied';
  END IF;
  INSERT INTO afiyeat_geo.backfill_changes (run_id, item_kind, item_id, user_id, field_key, value, outcome, row_version)
  VALUES (p_run, p_kind, p_item, v_user, p_key, v_value, v_outcome, v_ver);
  RETURN v_outcome;
END $$;

-- Undo a run: remove each value it wrote, only where the row is exactly as the backfill left it (same row
-- version, same value). Anything saved since - by the person, even the same choice - is kept.
CREATE OR REPLACE FUNCTION afiyeat_geo.revert_run(p_run uuid)
RETURNS TABLE (reverted integer, kept_changed integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c record; v_now text; v_ver text; v_rec text; v_ok boolean; n_rev integer := 0; n_kept integer := 0;
BEGIN
  FOR c IN SELECT * FROM afiyeat_geo.backfill_changes WHERE run_id = p_run AND outcome = 'applied' ORDER BY item_kind, item_id FOR UPDATE LOOP
    v_now := NULL; v_ver := NULL;
    IF c.item_kind = 'restaurant' THEN
      SELECT o."values" ->> c.field_key, o.xmin::text INTO v_now, v_ver FROM public.restaurant_owner_values o WHERE o.restaurant_id = c.item_id FOR UPDATE;
    ELSE
      SELECT o."values" ->> c.field_key, o.xmin::text INTO v_now, v_ver FROM public.custom_list_item_owner_values o WHERE o.item_id = c.item_id FOR UPDATE;
    END IF;
    -- The recorded version as it is now (reverting another field of the same item moves it on).
    SELECT row_version INTO v_rec FROM afiyeat_geo.backfill_changes
     WHERE item_kind = c.item_kind AND item_id = c.item_id AND field_key = c.field_key;
    v_ok := v_now IS NOT DISTINCT FROM c.value AND v_ver IS NOT DISTINCT FROM v_rec;
    IF v_ok THEN
      IF c.item_kind = 'restaurant' THEN
        UPDATE public.restaurant_owner_values SET "values" = "values" - c.field_key WHERE restaurant_id = c.item_id RETURNING xmin::text INTO v_ver;
        DELETE FROM public.restaurant_owner_values WHERE restaurant_id = c.item_id AND "values" = '{}'::jsonb;
      ELSE
        UPDATE public.custom_list_item_owner_values SET "values" = "values" - c.field_key WHERE item_id = c.item_id RETURNING xmin::text INTO v_ver;
      END IF;
      -- Another field of the same item reverted next sees the version this revert produced.
      UPDATE afiyeat_geo.backfill_changes SET row_version = v_ver
       WHERE run_id = p_run AND item_kind = c.item_kind AND item_id = c.item_id AND outcome = 'applied' AND row_version = v_rec;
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

REVOKE ALL ON FUNCTION afiyeat_geo.apply_change(uuid, text, uuid, text, text, text), afiyeat_geo.revert_run(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION afiyeat_geo.apply_change(uuid, text, uuid, text, text, text), afiyeat_geo.revert_run(uuid) FROM anon, authenticated';
  END IF;
END $$;
