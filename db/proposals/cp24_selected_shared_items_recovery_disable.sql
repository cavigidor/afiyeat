-- 9e recovery option 1 (any time, before or after real use): switch CP24 bulk copy off.
-- Signed-in callers lose EXECUTE on the two public RPCs. Nothing is deleted: receipts, item origins
-- and every copied shared-list item stay exactly as they are. Ordinary shared-list reads and edits,
-- conversion, and older clients are unaffected (they never call these RPCs).
-- The 1.1 app shows the copy action as unavailable; there is no partial state because each copy is
-- one transaction. Reverse with cp24_recovery_enable.sql.
REVOKE EXECUTE ON FUNCTION public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text),
  public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
