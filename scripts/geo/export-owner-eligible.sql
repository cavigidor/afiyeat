-- CP26.1 geographic backfill: READ-ONLY export of ONE account's eligible items, for the local dry run.
--
-- Run only against a local restore of an authorized protected backup, never against production, through
-- scripts/geo/owner-dry-run.ts (which checks the target is local, opens a read-only session and keeps the
-- output in the protected folder). psql variables, set by that script and never printed:
--   :'owner'  the one account whose items are exported (the owner's own)
--   :'salt'   a one-off salt, so the account appears as a hash, not its id
--
-- Exports, per eligible item: kind, id, the hashed account, preset, name, and only the geographic field and
-- (for wines) producer, label name and vineyard. Never notes, ratings, photos, addresses, coordinates, Apple
-- Place IDs, emails or any other account's rows. snapshot_at is the latest save in the exported data (the
-- data cannot be newer than that), so the apply step can skip anything saved after it.
\set ON_ERROR_STOP on
BEGIN TRANSACTION READ ONLY;
WITH owner AS (SELECT :'owner'::uuid AS id),
geo_lists AS (
  SELECT l.id,
         CASE l.icon WHEN '🍽️' THEN 'restaurants' WHEN '🫘' THEN 'coffee_beans' WHEN '🍷' THEN 'wines' WHEN '🌍' THEN 'travel' END AS preset
    FROM public.custom_lists l, owner
   WHERE l.user_id = owner.id AND l.icon IN ('🍽️', '🫘', '🍷', '🌍')
), keyed AS (
  SELECT g.*, CASE g.preset WHEN 'restaurants' THEN 'c_cuisine' WHEN 'coffee_beans' THEN 'c_origin' WHEN 'wines' THEN 'c_region' ELSE 'c_country' END AS key
    FROM geo_lists g
), rows AS (
  -- List items whose list has the preset's field, defined and not hidden.
  SELECT 'list_item' AS kind, i.id, md5(:'salt' || i.user_id::text) AS account, k.preset, i.name,
         jsonb_strip_nulls(jsonb_build_object(
           k.key, v."values" -> k.key,
           'c_wine_name', CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_wine_name' END,
           'c_producer',  CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_producer' END,
           'c_vineyard',  CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_vineyard' END)) AS "values",
         greatest(i.updated_at, v.updated_at) AS touched
    FROM keyed k
    JOIN public.custom_list_owner_settings s ON s.list_id = k.id
    JOIN public.custom_list_items i ON i.list_id = k.id
    JOIN owner ON i.user_id = owner.id
    LEFT JOIN public.custom_list_item_owner_values v ON v.item_id = i.id
   WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(s.fields) d
                  WHERE d ->> 'key' = k.key AND d ->> 'type' = 'text' AND COALESCE(d ->> 'hidden', 'false') <> 'true')
  UNION ALL
  -- My Restaurants places that are restaurants (not cafés or bars, by Apple category only).
  SELECT 'restaurant', r.id, md5(:'salt' || r.user_id::text), 'restaurants', r.name,
         jsonb_strip_nulls(jsonb_build_object('c_cuisine', o."values" -> 'c_cuisine')),
         greatest(r.updated_at, o.updated_at)
    FROM public.restaurants r
    JOIN owner ON r.user_id = owner.id
    LEFT JOIN public.restaurant_owner_values o ON o.restaurant_id = r.id
   WHERE COALESCE(r.category, '') NOT IN ('Cafe', 'Nightlife', 'Brewery', 'Winery', 'Distillery')
)
SELECT json_build_object(
  'snapshot_at', COALESCE((SELECT max(touched) FROM rows), now()),
  'rows', COALESCE((SELECT json_agg(json_build_object('kind', kind, 'id', id, 'account', account, 'preset', preset, 'name', name, 'values', "values")) FROM rows), '[]'::json)
) AS export;
ROLLBACK;
