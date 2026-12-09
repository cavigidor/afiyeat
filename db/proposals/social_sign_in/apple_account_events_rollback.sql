-- Removes Apple account-change handling (CP10). Deletes the recorded events.
DROP FUNCTION IF EXISTS public.handle_apple_account_event(text, text, text, timestamptz);
DROP TABLE IF EXISTS public.apple_account_events;
