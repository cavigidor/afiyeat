-- Reverses guest_browsing_signed_out_off.sql: the grants guest_browsing.sql (9d) sets for anon.
GRANT EXECUTE ON FUNCTION
  public.guest_collections(text, integer, integer),
  public.guest_collection_presets(),
  public.guest_collection(uuid, integer, integer),
  public.guest_search_profiles(text, integer, integer),
  public.guest_profile(uuid, integer, integer),
  public.guest_list(uuid, uuid, integer, integer)
  TO anon;
NOTIFY pgrst, 'reload schema';
