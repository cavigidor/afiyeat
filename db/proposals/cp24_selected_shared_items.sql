-- CP24 proposal. Run only after shared_lists_v2.sql (consolidated gate 9c).
-- Every request is scoped to the signed-in owner/member and one exact selection.
-- Existing conversion, direct edits, list visibility and Storage policies are unchanged.
BEGIN;

CREATE SCHEMA IF NOT EXISTS afiyeat_bulk;
REVOKE ALL ON SCHEMA afiyeat_bulk FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA afiyeat_bulk TO authenticated;

CREATE TABLE IF NOT EXISTS afiyeat_bulk.receipts (
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  list_id uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  result jsonb NOT NULL,
  PRIMARY KEY (actor_id, request_id)
);
CREATE INDEX IF NOT EXISTS cp24_receipts_target ON afiyeat_bulk.receipts (list_id);
CREATE INDEX IF NOT EXISTS cp24_receipts_selection ON afiyeat_bulk.receipts (actor_id, fingerprint);
ALTER TABLE afiyeat_bulk.receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON afiyeat_bulk.receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON afiyeat_bulk.receipts TO authenticated;
DROP POLICY IF EXISTS selected_receipts ON afiyeat_bulk.receipts;
CREATE POLICY selected_receipts ON afiyeat_bulk.receipts TO authenticated
  USING (actor_id = (SELECT auth.uid()))
  WITH CHECK (actor_id = (SELECT auth.uid()) AND public.is_shared_list_member(list_id, actor_id));

CREATE TABLE IF NOT EXISTS afiyeat_bulk.item_origins (
  list_id uuid NOT NULL REFERENCES public.shared_lists(id) ON DELETE CASCADE,
  source_kind text NOT NULL,
  source_item_id uuid NOT NULL,
  shared_item_id uuid NOT NULL REFERENCES public.shared_list_items(id) ON DELETE CASCADE,
  PRIMARY KEY (list_id, source_kind, source_item_id)
);
CREATE INDEX IF NOT EXISTS cp24_origin_shared_item ON afiyeat_bulk.item_origins (shared_item_id);
ALTER TABLE afiyeat_bulk.item_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON afiyeat_bulk.item_origins FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON afiyeat_bulk.item_origins TO authenticated;
DROP POLICY IF EXISTS bulk_item_origins ON afiyeat_bulk.item_origins;
CREATE POLICY bulk_item_origins ON afiyeat_bulk.item_origins TO authenticated
  USING (public.is_shared_list_member(list_id, (SELECT auth.uid())))
  WITH CHECK (public.is_shared_list_member(list_id, (SELECT auth.uid())));

-- Mirrors CP15/CP23 src/lib/statusMeaning.ts. A modern personal status
-- uses its current name. An unrecognized name is neither wish nor done.
CREATE OR REPLACE FUNCTION afiyeat_bulk.status_name(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT lower(btrim(regexp_replace(p_name, '[[:space:]]+', ' ', 'g')))
$$;

CREATE OR REPLACE FUNCTION afiyeat_bulk.personal_meaning(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN afiyeat_bulk.status_name(p_name) IN
      ('been', 'been there', 'visited', 'tried', 'watched', 'read', 'finished', 'done', 'completed', 'seen', 'went') THEN 'done'
    WHEN afiyeat_bulk.status_name(p_name) IN
      ('want to go', 'want to try', 'want to watch', 'want to visit', 'want to read', 'want to do', 'planned', 'to do') THEN 'wish'
    ELSE 'other'
  END
$$;

CREATE OR REPLACE FUNCTION afiyeat_bulk.check_copy_access(
  p_viewer uuid, p_kind text, p_source uuid, p_items uuid[], p_target uuid, p_partner uuid, p_name text
)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_viewer IS DISTINCT FROM auth.uid()
    OR p_kind IS NULL OR p_kind NOT IN ('restaurants', 'personal', 'shared')
    OR (p_source IS NULL) <> (p_kind = 'restaurants')
    OR cardinality(p_items) IS NULL OR cardinality(p_items) NOT BETWEEN 1 AND 20000
    OR p_partner IS NULL OR p_partner = p_viewer OR public.is_blocked_pair(p_viewer, p_partner)
    OR (p_target IS NOT NULL AND (p_target = p_source OR p_name IS NOT NULL))
    OR (p_target IS NULL AND (p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 100)) THEN
    RAISE EXCEPTION 'This share request is unavailable.' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(DISTINCT id) FROM unnest(p_items) AS s(id)) <> cardinality(p_items) THEN
    RAISE EXCEPTION 'Review the selected items.' USING ERRCODE = '23514';
  END IF;
  IF (p_kind = 'personal' AND NOT EXISTS (
        SELECT 1 FROM public.custom_lists WHERE id = p_source AND user_id = p_viewer
      )) OR (p_kind = 'shared' AND NOT public.is_shared_list_member(p_source, p_viewer)) THEN
    RAISE EXCEPTION 'The source list is unavailable.' USING ERRCODE = '42501';
  END IF;
  IF p_target IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.shared_lists l WHERE l.id = p_target
      AND public.is_shared_list_member(l.id, p_viewer)
      AND p_partner = CASE WHEN l.user_a = p_viewer THEN l.user_b ELSE l.user_a END
  ) THEN
    RAISE EXCEPTION 'The destination is unavailable.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Older projects inherit folder reads and restaurant writes implicitly.
-- A fresh Data API does not. Keep these scoped read/lock helpers outside
-- the exposed schema instead of granting table access to the API roles.
CREATE OR REPLACE FUNCTION afiyeat_bulk.owned_restaurant_folder_names(p_item uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT ARRAY(
    SELECT f.name FROM public.restaurants i
    JOIN public.folders f ON f.id = ANY(i.folder_ids) AND f.user_id = i.user_id
    WHERE i.id = p_item AND i.user_id = auth.uid()
    ORDER BY f.id
  )
$$;

CREATE OR REPLACE FUNCTION afiyeat_bulk.lock_owned_restaurants(p_items uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR cardinality(p_items) IS NULL OR cardinality(p_items) NOT BETWEEN 1 AND 20000 THEN
    RAISE EXCEPTION 'This share request is unavailable.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.restaurants WHERE id = ANY(p_items) AND user_id = v_actor ORDER BY id FOR SHARE;
  PERFORM 1 FROM public.folders WHERE user_id = v_actor AND id IN (
    SELECT unnest(folder_ids) FROM public.restaurants WHERE id = ANY(p_items) AND user_id = v_actor
  ) ORDER BY id FOR SHARE;
END;
$$;

-- The same frozen plan drives the review and the write. No private notes,
-- addresses, prices, ratings, visit dates or photos are read into this plan.
CREATE OR REPLACE FUNCTION afiyeat_bulk.copy_plan(
  p_viewer uuid, p_kind text, p_source uuid, p_items uuid[], p_target uuid, p_partner uuid, p_name text
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_source jsonb := jsonb_build_object('name', 'My Restaurants', 'icon', '🍽️', 'color', '#D2452B',
    'show_location', true, 'show_price', true, 'show_rating', true);
  v_target jsonb;
  v_rows jsonb;
BEGIN
  PERFORM afiyeat_bulk.check_copy_access(p_viewer, p_kind, p_source, p_items, p_target, p_partner, p_name);
  IF p_kind = 'personal' THEN
    SELECT to_jsonb(s) INTO v_source FROM (
      SELECT name, icon, color, show_location, show_price, show_rating, status_todo_label, status_done_label
      FROM public.custom_lists WHERE id = p_source AND user_id = p_viewer
    ) s;
  ELSIF p_kind = 'shared' THEN
    SELECT to_jsonb(s) INTO v_source FROM (
      SELECT name, icon, color, show_location, show_price, show_rating, user_a, user_b
      FROM public.shared_lists WHERE id = p_source
    ) s;
  END IF;
  IF p_target IS NOT NULL THEN
    SELECT to_jsonb(s) INTO v_target FROM (
      SELECT id, name, icon, show_location, user_a, user_b FROM public.shared_lists WHERE id = p_target
    ) s;
    IF v_target->>'icon' IS DISTINCT FROM v_source->>'icon' THEN
      RAISE EXCEPTION 'The destination is incompatible.' USING ERRCODE = '23514';
    END IF;
  END IF;

  WITH source_rows AS (
    SELECT i.id, i.name, i.updated_at AT TIME ZONE 'UTC' AS revision, i.apple_place_id,
      (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL) AS has_location,
      NULL::uuid AS source_status, NULL::integer AS source_order,
      CASE i.status WHEN 'went_to' THEN 'done' ELSE 'wish' END AS meaning,
      CASE i.status WHEN 'went_to' THEN 'Been There' ELSE 'To Go' END AS label,
      afiyeat_bulk.owned_restaurant_folder_names(i.id) AS categories
    FROM public.restaurants i
    WHERE p_kind = 'restaurants' AND i.id = ANY(p_items) AND i.user_id = p_viewer
      AND NOT public.is_moderation_hidden('restaurant', i.id, i.user_id)

    UNION ALL

    SELECT i.id, i.name, i.updated_at AT TIME ZONE 'UTC', i.apple_place_id,
      (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL),
      i.status_id, t.sort_order,
      CASE WHEN i.status_id IS NULL THEN CASE i.status WHEN 'done' THEN 'done' ELSE 'wish' END
           ELSE afiyeat_bulk.personal_meaning(t.name) END,
      COALESCE(t.name, CASE WHEN i.status_id IS NOT NULL THEN 'Unclassified'
                            WHEN i.status = 'done' THEN v_source->>'status_done_label'
                            ELSE v_source->>'status_todo_label' END),
      ARRAY(SELECT c.name FROM public.custom_list_types c WHERE c.list_id = p_source
        AND (c.id = i.type_id OR c.id = ANY(i.type_ids)) ORDER BY c.id)
    FROM public.custom_list_items i
    LEFT JOIN public.custom_list_statuses t ON t.id = i.status_id AND t.list_id = i.list_id
    WHERE p_kind = 'personal' AND i.id = ANY(p_items) AND i.list_id = p_source AND i.user_id = p_viewer
      AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)

    UNION ALL

    SELECT i.id, i.name, i.updated_at AT TIME ZONE 'UTC', i.apple_place_id,
      (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL),
      i.status_id, t.sort_order,
      COALESCE(t.meaning, CASE WHEN i.status_id IS NOT NULL THEN 'other'
                               WHEN i.status = 'went_to' THEN 'done' ELSE 'wish' END),
      COALESCE(t.name, CASE WHEN i.status_id IS NOT NULL THEN 'Unclassified'
                            WHEN i.status = 'went_to' THEN 'Been There' ELSE 'To Go' END),
      ARRAY(SELECT c.name FROM public.shared_list_types c WHERE c.list_id = p_source AND c.id = ANY(i.type_ids) ORDER BY c.id)
    FROM public.shared_list_items i
    LEFT JOIN public.shared_list_statuses t ON t.id = i.status_id AND t.list_id = i.list_id
    WHERE p_kind = 'shared' AND i.id = ANY(p_items) AND i.list_id = p_source
      AND NOT public.is_moderation_hidden('shared_list_item', i.id, i.added_by)
  ), mapped AS (
    SELECT s.*, x.id AS target_status, CASE WHEN p_target IS NULL THEN left(btrim(s.label), 40) ELSE x.name END AS target_label, x.sort_order AS target_order,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('name', category, 'targetName', CASE WHEN p_target IS NULL THEN left(btrim(category), 40) ELSE c.name END,
          'targetId', c.id) ORDER BY category)
        FROM (SELECT DISTINCT unnest(s.categories) AS category) k
        LEFT JOIN LATERAL (
          SELECT id, name FROM public.shared_list_types
          WHERE list_id = p_target AND afiyeat_bulk.status_name(name) = afiyeat_bulk.status_name(category)
          ORDER BY sort_order NULLS LAST, id LIMIT 1
        ) c ON true
      ), '[]'::jsonb) AS category_map
    FROM source_rows s
    LEFT JOIN LATERAL (
      SELECT id, name, sort_order FROM public.shared_list_statuses WHERE list_id = p_target AND meaning = s.meaning
      ORDER BY (afiyeat_bulk.status_name(name) = afiyeat_bulk.status_name(s.label)) DESC, sort_order NULLS LAST, id LIMIT 1
    ) x ON true
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.id), '[]') INTO v_rows FROM mapped m;

  RETURN jsonb_build_object('kind', p_kind, 'sourceId', p_source, 'source', v_source, 'target', v_target, 'partner', p_partner,
    'name', btrim(p_name), 'rows', v_rows,
    'requested', ARRAY(SELECT id FROM unnest(p_items) AS i(id) ORDER BY id));
END;
$$;

CREATE OR REPLACE FUNCTION afiyeat_bulk.plan_version(p_plan jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT encode(sha256(convert_to(p_plan::text, 'UTF8')), 'hex')
$$;

CREATE OR REPLACE FUNCTION public.review_selected_shared_items(
  p_viewer uuid, p_kind text, p_source uuid, p_items uuid[], p_target uuid, p_partner uuid, p_name text
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_plan jsonb := afiyeat_bulk.copy_plan(p_viewer, p_kind, p_source, p_items, p_target, p_partner, p_name);
BEGIN
  RETURN jsonb_build_object('version', afiyeat_bulk.plan_version(v_plan), 'sourceName', v_plan#>>'{source,name}',
    'icon', v_plan#>>'{source,icon}', 'destinationName', COALESCE(v_plan#>>'{target,name}', v_plan->>'name'),
    'items', (SELECT COALESCE(jsonb_agg(row - 'apple_place_id' - 'has_location' ORDER BY row->>'id'), '[]')
              FROM jsonb_array_elements(v_plan->'rows') AS r(row)));
END;
$$;

-- Remove the original CP24 signature if this proposal was rehearsed earlier.
DROP FUNCTION IF EXISTS public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,jsonb);

CREATE OR REPLACE FUNCTION public.copy_selected_shared_items(
  p_viewer uuid, p_kind text, p_source uuid, p_items uuid[], p_request uuid,
  p_target uuid, p_partner uuid, p_name text, p_review text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_plan jsonb;
  v_fingerprint text;
  v_receipt afiyeat_bulk.receipts%ROWTYPE;
  v_list uuid := p_target;
  v_item record;
  v_status uuid;
  v_categories uuid[];
  v_location boolean;
  v_added integer := 0;
  v_duplicate integer := 0;
  v_failed integer;
  v_result jsonb;
  v_new_item uuid;
BEGIN
  IF p_request IS NULL OR p_review IS NULL OR p_review !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Review the selected items.' USING ERRCODE = '23514';
  END IF;
  PERFORM afiyeat_bulk.check_copy_access(p_viewer, p_kind, p_source, p_items, p_target, p_partner, p_name);

  v_fingerprint := afiyeat_bulk.plan_version(jsonb_build_array(p_kind, p_source,
    ARRAY(SELECT id FROM unnest(p_items) AS i(id) ORDER BY id), p_target, p_partner, btrim(p_name), p_review));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_viewer::text || p_request::text, 24));
  IF p_target IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_viewer::text || v_fingerprint, 25));
  END IF;
  SELECT * INTO v_receipt FROM afiyeat_bulk.receipts WHERE actor_id = p_viewer AND request_id = p_request;
  IF NOT FOUND AND p_target IS NULL THEN
    SELECT * INTO v_receipt FROM afiyeat_bulk.receipts WHERE actor_id = p_viewer AND fingerprint = v_fingerprint
      ORDER BY request_id LIMIT 1;
  END IF;
  IF v_receipt.request_id IS NOT NULL THEN
    IF v_receipt.fingerprint <> v_fingerprint OR NOT public.is_shared_list_member(v_receipt.list_id, p_viewer) THEN
      RAISE EXCEPTION 'The previous share is unavailable.' USING ERRCODE = '42501';
    END IF;
    RETURN v_receipt.result || jsonb_build_object('reused', true);
  END IF;

  -- Lock shared lists in stable order, including when two lists copy to one
  -- another. Pin existing configuration and selected rows until the write.
  PERFORM 1 FROM public.shared_lists WHERE id = p_target OR (p_kind = 'shared' AND id = p_source) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.shared_list_statuses WHERE list_id = p_target OR (p_kind = 'shared' AND list_id = p_source) ORDER BY id FOR SHARE;
  PERFORM 1 FROM public.shared_list_types WHERE list_id = p_target OR (p_kind = 'shared' AND list_id = p_source) ORDER BY id FOR SHARE;
  IF p_kind = 'restaurants' THEN
    PERFORM afiyeat_bulk.lock_owned_restaurants(p_items);
  ELSIF p_kind = 'personal' THEN
    PERFORM 1 FROM public.custom_lists WHERE id = p_source AND user_id = p_viewer FOR SHARE;
    PERFORM 1 FROM public.custom_list_statuses WHERE list_id = p_source ORDER BY id FOR SHARE;
    PERFORM 1 FROM public.custom_list_types WHERE list_id = p_source ORDER BY id FOR SHARE;
    PERFORM 1 FROM public.custom_list_items WHERE list_id = p_source AND id = ANY(p_items) AND user_id = p_viewer ORDER BY id FOR SHARE;
  ELSE
    PERFORM 1 FROM public.shared_list_items WHERE list_id = p_source AND id = ANY(p_items) ORDER BY id FOR SHARE;
  END IF;

  v_plan := afiyeat_bulk.copy_plan(p_viewer, p_kind, p_source, p_items, p_target, p_partner, p_name);
  IF afiyeat_bulk.plan_version(v_plan) <> p_review THEN
    RAISE EXCEPTION 'The reviewed selection or list settings changed.' USING ERRCODE = '23514';
  END IF;
  v_failed := cardinality(p_items) - jsonb_array_length(v_plan->'rows');
  IF p_target IS NULL AND v_failed > 0 THEN
    RAISE EXCEPTION 'Some selected items are unavailable. No shared list was created.' USING ERRCODE = '23514';
  END IF;

  v_location := (v_plan#>>'{source,show_location}')::boolean;
  IF p_target IS NULL THEN
    INSERT INTO public.shared_lists (name, user_a, user_b, icon, color, show_location, show_price, show_rating, show_photos)
    VALUES (v_plan->>'name', p_viewer, p_partner, v_plan#>>'{source,icon}', v_plan#>>'{source,color}', v_location,
      (v_plan#>>'{source,show_price}')::boolean, (v_plan#>>'{source,show_rating}')::boolean, false)
    RETURNING id INTO v_list;

    INSERT INTO public.shared_list_statuses (list_id, user_id, name, meaning, sort_order)
    SELECT v_list, p_viewer, label, meaning, sort_order
    FROM (
      SELECT DISTINCT ON (afiyeat_bulk.status_name(label), meaning)
        left(btrim(label), 40) AS label, meaning, COALESCE(source_order, CASE meaning WHEN 'wish' THEN 0 WHEN 'other' THEN 1 ELSE 2 END) AS sort_order
      FROM jsonb_to_recordset(v_plan->'rows') AS r(label text, meaning text, source_order integer)
      ORDER BY afiyeat_bulk.status_name(label), meaning, source_order NULLS LAST, label
    ) s
    WHERE s.label <> '' AND NOT EXISTS (
      SELECT 1 FROM public.shared_list_statuses t
      WHERE t.list_id = v_list AND afiyeat_bulk.status_name(t.name) = afiyeat_bulk.status_name(s.label) AND t.meaning = s.meaning
    );

    INSERT INTO public.shared_list_types (list_id, user_id, name, color)
    SELECT v_list, p_viewer, name, v_plan#>>'{source,color}' FROM (
      SELECT DISTINCT left(btrim(category), 40) AS name
      FROM jsonb_to_recordset(v_plan->'rows') AS r(categories text[]), unnest(r.categories) AS category
      WHERE btrim(category) <> ''
    ) c;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(v_plan->'rows')
    AS r(id uuid, name text, apple_place_id text, has_location boolean, meaning text, label text, target_status uuid, category_map jsonb)
  LOOP
    IF p_target IS NOT NULL AND (
      EXISTS (SELECT 1 FROM afiyeat_bulk.item_origins o
        WHERE o.list_id = v_list AND o.source_kind = p_kind AND o.source_item_id = v_item.id)
      OR EXISTS (
        SELECT 1 FROM public.shared_list_items i WHERE i.list_id = v_list AND
          ((v_location AND v_item.apple_place_id IS NOT NULL AND i.apple_place_id = v_item.apple_place_id)
            OR (i.apple_place_id IS NULL AND v_item.apple_place_id IS NULL AND NOT v_item.has_location
              AND i.address IS NULL AND i.latitude IS NULL AND i.longitude IS NULL
              AND lower(btrim(i.name)) = lower(btrim(v_item.name))))
      )
    ) THEN
      v_duplicate := v_duplicate + 1;
      CONTINUE;
    END IF;

    IF p_target IS NULL THEN
      SELECT id INTO v_status FROM public.shared_list_statuses
        WHERE list_id = v_list AND meaning = v_item.meaning AND afiyeat_bulk.status_name(name) = afiyeat_bulk.status_name(left(btrim(v_item.label), 40))
        ORDER BY sort_order NULLS LAST, id LIMIT 1;
      SELECT array_agg(DISTINCT c.id) INTO v_categories FROM public.shared_list_types c WHERE c.list_id = v_list
        AND afiyeat_bulk.status_name(c.name) IN (SELECT afiyeat_bulk.status_name(left(btrim(category->>'name'), 40)) FROM jsonb_array_elements(v_item.category_map) category);
      IF v_status IS NULL THEN
        RAISE EXCEPTION 'The reviewed status could not be created.' USING ERRCODE = '23514';
      END IF;
    ELSE
      v_status := v_item.target_status;
      SELECT array_agg(DISTINCT (c->>'targetId')::uuid) INTO v_categories
      FROM jsonb_array_elements(v_item.category_map) c WHERE c->>'targetId' IS NOT NULL;
      IF v_status IS NULL THEN
        v_failed := v_failed + 1;
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO public.shared_list_items (list_id, added_by, name, apple_place_id, status_id, status, type_ids)
    VALUES (v_list, p_viewer, v_item.name,
      CASE WHEN v_location AND (p_target IS NULL OR (v_plan#>>'{target,show_location}')::boolean) THEN v_item.apple_place_id END,
      v_status, CASE WHEN v_item.meaning = 'done' THEN 'went_to' ELSE 'to_go' END, COALESCE(v_categories, '{}'))
    RETURNING id INTO v_new_item;
    INSERT INTO afiyeat_bulk.item_origins (list_id, source_kind, source_item_id, shared_item_id)
      VALUES (v_list, p_kind, v_item.id, v_new_item) ON CONFLICT (list_id, source_kind, source_item_id) DO NOTHING;
    v_added := v_added + 1;
  END LOOP;

  v_result := jsonb_build_object('listId', v_list, 'added', v_added, 'alreadyPresent', v_duplicate, 'unavailable', v_failed);
  INSERT INTO afiyeat_bulk.receipts (actor_id, request_id, fingerprint, list_id, result)
    VALUES (p_viewer, p_request, v_fingerprint, v_list, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA afiyeat_bulk FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION afiyeat_bulk.status_name(text), afiyeat_bulk.personal_meaning(text),
  afiyeat_bulk.check_copy_access(uuid,text,uuid,uuid[],uuid,uuid,text),
  afiyeat_bulk.copy_plan(uuid,text,uuid,uuid[],uuid,uuid,text), afiyeat_bulk.plan_version(jsonb),
  afiyeat_bulk.owned_restaurant_folder_names(uuid), afiyeat_bulk.lock_owned_restaurants(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text),
  public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text),
  public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,text) TO authenticated;

COMMIT;
