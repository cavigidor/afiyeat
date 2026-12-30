-- Removes the hidden-value guard (CP9). Changes no data.
DROP TRIGGER IF EXISTS custom_list_items_keep_hidden_values ON public.custom_list_items;
DROP FUNCTION IF EXISTS public.custom_list_items_keep_hidden_values();
