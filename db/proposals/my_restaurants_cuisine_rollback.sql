-- Removes My Restaurants Cuisine (CP9). Deletes every saved cuisine: back up
-- public.restaurant_owner_values first if any should be kept.
DROP TABLE IF EXISTS public.restaurant_owner_values;
DROP FUNCTION IF EXISTS public.restaurant_owner_values_touch();
