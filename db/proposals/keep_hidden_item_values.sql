-- =====================================================================
-- Keep hidden list-item values when an older app version saves (CP9).
-- PROPOSAL - not applied anywhere hosted.
--
-- The problem: app versions before Lists V2 (main 9baf34e and every build
-- from it, including the current web app until it is updated) write NULL
-- into every column a list doesn't show when an item is edited - Notes,
-- the address and pin, price, rating, and the inactive price/rating style.
-- So editing an item in an older app erases values saved while the field
-- was visible. The new app never does this (it leaves hidden columns out of
-- its update; src/lib/listItemSave.ts customListItemPayload).
--
-- The fix, on the server so it covers every client: when an update would
-- turn a value into NULL in a column the item's list currently doesn't
-- show, the old value is kept. Nothing else changes:
--   - visible fields can still be cleared (the person can see what they do);
--   - inserts are untouched;
--   - no existing row is read or rewritten by this migration;
--   - no app needs to update, and nobody is forced to upgrade.
-- The rule matches the new app's own (hidden = left alone), so the new app
-- behaves exactly as before.
--
-- SECURITY INVOKER: it reads only the list the updater can already see.
-- No transaction statements: the migration runner supplies the transaction.
-- Safe to run twice. Rollback: keep_hidden_item_values_rollback.sql.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.custom_list_items_keep_hidden_values()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  l record;
BEGIN
  SELECT show_location, show_price, price_mode, show_rating, rating_mode, show_notes
    INTO l
    FROM public.custom_lists
   WHERE id = NEW.list_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NOT COALESCE(l.show_notes, true) THEN
    NEW.notes := COALESCE(NEW.notes, OLD.notes);
  END IF;
  IF NOT COALESCE(l.show_location, true) THEN
    -- The place is one unit: only restored when the whole location was blanked.
    IF NEW.address IS NULL AND NEW.latitude IS NULL AND NEW.longitude IS NULL AND NEW.apple_place_id IS NULL THEN
      NEW.address := OLD.address;
      NEW.latitude := OLD.latitude;
      NEW.longitude := OLD.longitude;
      NEW.apple_place_id := OLD.apple_place_id;
    END IF;
  END IF;
  IF NOT (COALESCE(l.show_price, true) AND COALESCE(l.price_mode, 'dollar') = 'dollar') THEN
    NEW.price_level := COALESCE(NEW.price_level, OLD.price_level);
  END IF;
  IF NOT (COALESCE(l.show_price, true) AND l.price_mode = 'manual') THEN
    NEW.price_manual := COALESCE(NEW.price_manual, OLD.price_manual);
  END IF;
  IF NOT (COALESCE(l.show_rating, true) AND COALESCE(l.rating_mode, 'stars_5') <> 'manual') THEN
    NEW.rating := COALESCE(NEW.rating, OLD.rating);
  END IF;
  IF NOT (COALESCE(l.show_rating, true) AND l.rating_mode = 'manual') THEN
    NEW.rating_manual := COALESCE(NEW.rating_manual, OLD.rating_manual);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.custom_list_items_keep_hidden_values() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS custom_list_items_keep_hidden_values ON public.custom_list_items;
-- Only when one of these columns is part of the update.
CREATE TRIGGER custom_list_items_keep_hidden_values
  BEFORE UPDATE OF notes, address, latitude, longitude, apple_place_id, price_level, price_manual, rating, rating_manual
  ON public.custom_list_items
  FOR EACH ROW EXECUTE FUNCTION public.custom_list_items_keep_hidden_values();
