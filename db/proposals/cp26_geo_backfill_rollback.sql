-- CP26 geographic backfill: remove the bookkeeping. Revert any applied run first
-- (SELECT * FROM afiyeat_geo.revert_run('<run id>')); this file refuses to drop
-- records of values that are still applied, so they can always be undone.
DO $$
BEGIN
  IF to_regclass('afiyeat_geo.backfill_changes') IS NOT NULL
     AND EXISTS (SELECT 1 FROM afiyeat_geo.backfill_changes WHERE outcome = 'applied') THEN
    RAISE EXCEPTION 'applied backfill changes exist: revert their runs first';
  END IF;
END $$;
DROP FUNCTION IF EXISTS afiyeat_geo.apply_change(uuid, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS afiyeat_geo.apply_change(uuid, text, uuid, text, text);
DROP FUNCTION IF EXISTS afiyeat_geo.revert_run(uuid);
DROP TABLE IF EXISTS afiyeat_geo.backfill_changes;
DROP TABLE IF EXISTS afiyeat_geo.backfill_runs;
DROP SCHEMA IF EXISTS afiyeat_geo;
