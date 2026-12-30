-- 9e recovery option 2 (ONLY before any real use): remove CP24 completely.
-- Refuses to run if a single receipt or item origin exists, so it can never discard copy history.
-- After real use, use option 1 (switch off) and fix forward with a reviewed corrective proposal.
BEGIN;
DO $$
BEGIN
  IF to_regclass('afiyeat_bulk.receipts') IS NULL THEN
    RAISE EXCEPTION 'CP24 is not installed; nothing to remove.';
  END IF;
  IF EXISTS (SELECT 1 FROM afiyeat_bulk.receipts) OR EXISTS (SELECT 1 FROM afiyeat_bulk.item_origins) THEN
    RAISE EXCEPTION 'CP24 has been used (receipts or item origins exist). Do not remove: switch it off and fix forward.';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text);
DROP FUNCTION IF EXISTS public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text);
DROP SCHEMA afiyeat_bulk CASCADE;
COMMIT;
NOTIFY pgrst, 'reload schema';
