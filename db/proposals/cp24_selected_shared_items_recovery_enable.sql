-- Reverses cp24_recovery_disable.sql: the exact grants the CP24 proposal sets.
REVOKE ALL ON FUNCTION public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text),
  public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text),
  public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
