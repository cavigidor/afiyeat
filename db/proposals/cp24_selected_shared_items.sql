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

CREATE OR REPLACE FUNCTION public.copy_selected_shared_items(
  p_viewer uuid, p_kind text, p_source uuid, p_items uuid[], p_request uuid,
  p_target uuid, p_partner uuid, p_name text, p_revisions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_icon text := '🍽️';
  v_color text := '#D2452B';
  v_location boolean := true;
  v_price boolean := true;
  v_rating boolean := true;
  v_title text := btrim(p_name);
  v_ids uuid[];
  v_fingerprint text;
  v_receipt afiyeat_bulk.receipts%ROWTYPE;
  v_source_rows jsonb;
  v_list uuid := p_target;
  v_dest public.shared_lists%ROWTYPE;
  v_item record;
  v_status uuid;
  v_categories uuid[];
  v_added integer := 0;
  v_duplicate integer := 0;
  v_failed integer := 0;
  v_received integer;
  v_result jsonb;
  v_new_item uuid;
BEGIN
  IF v_actor IS NULL OR p_viewer IS DISTINCT FROM v_actor OR p_request IS NULL
     OR p_kind IS NULL OR p_kind NOT IN ('restaurants', 'personal', 'shared')
     OR jsonb_typeof(p_revisions) IS DISTINCT FROM 'object'
     OR (p_source IS NULL) <> (p_kind = 'restaurants')
     OR cardinality(p_items) IS NULL OR cardinality(p_items) NOT BETWEEN 1 AND 20000
     OR p_partner IS NULL OR p_partner = v_actor OR public.is_blocked_pair(v_actor, p_partner)
     OR (p_target IS NOT NULL AND (p_target = p_source OR p_name IS NOT NULL))
     OR (p_target IS NULL AND (v_title IS NULL OR char_length(v_title) NOT BETWEEN 1 AND 100)) THEN
    RAISE EXCEPTION 'This share request is unavailable.' USING ERRCODE = '42501';
  END IF;

  SELECT array_agg(DISTINCT id ORDER BY id) INTO v_ids FROM unnest(p_items) AS x(id) WHERE id IS NOT NULL;
  IF cardinality(v_ids) IS DISTINCT FROM cardinality(p_items) OR NOT (p_revisions ?& v_ids::text[]) THEN
    RAISE EXCEPTION 'Review the selected items.' USING ERRCODE = '23514';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_array(
    p_kind, p_source, p_target, p_partner, v_title, v_ids, p_revisions
  )::text, 'UTF8')), 'hex');
  -- Serialize identical submissions before looking up receipts. Destination
  -- rows are separately locked to serialize deduplication across different requests.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text || p_request::text, 24));
  IF p_target IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text || v_fingerprint, 25));
  END IF;

  IF p_kind = 'personal' THEN
    SELECT icon, color, show_location, show_price, show_rating INTO v_icon, v_color, v_location, v_price, v_rating
    FROM public.custom_lists WHERE id = p_source AND user_id = v_actor FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The source list is unavailable.' USING ERRCODE = '42501'; END IF;
  ELSIF p_kind = 'shared' THEN
    IF NOT public.is_shared_list_member(p_source, v_actor) THEN
      RAISE EXCEPTION 'The source list is unavailable.' USING ERRCODE = '42501';
    END IF;
    SELECT icon, color, show_location, show_price, show_rating INTO v_icon, v_color, v_location, v_price, v_rating
    FROM public.shared_lists WHERE id = p_source FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The source list is unavailable.' USING ERRCODE = '42501'; END IF;
  END IF;

  SELECT * INTO v_receipt FROM afiyeat_bulk.receipts WHERE actor_id = v_actor AND request_id = p_request;
  IF NOT FOUND AND p_target IS NULL THEN
    SELECT * INTO v_receipt FROM afiyeat_bulk.receipts WHERE actor_id = v_actor AND fingerprint = v_fingerprint
      ORDER BY request_id LIMIT 1;
  END IF;
  IF v_receipt.request_id IS NOT NULL THEN
    IF v_receipt.fingerprint <> v_fingerprint OR NOT public.is_shared_list_member(v_receipt.list_id, v_actor) THEN
      RAISE EXCEPTION 'The previous share is unavailable.' USING ERRCODE = '42501';
    END IF;
    RETURN v_receipt.result || jsonb_build_object('reused', true);
  END IF;


  -- Read only transferable fields under the caller's own RLS. Dates, addresses,
  -- notes, prices, ratings, media and owner fields never enter the transfer.
  IF p_kind = 'restaurants' THEN
    SELECT jsonb_agg(to_jsonb(s)) INTO v_source_rows FROM (
      SELECT i.id, i.name, i.apple_place_id, (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL) AS has_location,
        CASE i.status WHEN 'went_to' THEN 'done' ELSE 'wish' END AS meaning,
        CASE i.status WHEN 'went_to' THEN 'Been There' ELSE 'To Go' END AS label,
        ARRAY(SELECT f.name FROM public.folders f WHERE f.id = ANY(i.folder_ids) AND f.user_id = v_actor) AS categories
      FROM public.restaurants i
      WHERE i.id = ANY(v_ids) AND i.user_id = v_actor
      AND NOT public.is_moderation_hidden('restaurant', i.id, i.user_id)
      AND i.updated_at IS NOT DISTINCT FROM (p_revisions->>i.id::text)::timestamptz
      ORDER BY i.id FOR SHARE OF i
    ) s;
  ELSIF p_kind = 'personal' THEN
    SELECT jsonb_agg(to_jsonb(s)) INTO v_source_rows FROM (
      SELECT i.id, i.name, i.apple_place_id, (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL) AS has_location,
        CASE WHEN i.status = 'done' THEN 'done' WHEN lower(t.name) IN ('reading', 'watching', 'in progress') THEN 'other' ELSE 'wish' END AS meaning,
        COALESCE(t.name, CASE WHEN i.status = 'done' THEN l.status_done_label ELSE l.status_todo_label END) AS label,
        ARRAY(SELECT c.name FROM public.custom_list_types c WHERE c.list_id = p_source
          AND (c.id = i.type_id OR c.id = ANY(i.type_ids))) AS categories
      FROM public.custom_list_items i
      JOIN public.custom_lists l ON l.id = i.list_id
      LEFT JOIN public.custom_list_statuses t ON t.id = i.status_id AND t.list_id = i.list_id
      WHERE i.id = ANY(v_ids) AND i.list_id = p_source AND i.user_id = v_actor
      AND NOT public.is_moderation_hidden('custom_list_item', i.id, i.user_id)
      AND i.updated_at IS NOT DISTINCT FROM (p_revisions->>i.id::text)::timestamptz
      ORDER BY i.id FOR SHARE OF i
    ) s;
  ELSE
    SELECT jsonb_agg(to_jsonb(s)) INTO v_source_rows FROM (
      SELECT i.id, i.name, i.apple_place_id, (i.address IS NOT NULL OR i.latitude IS NOT NULL OR i.longitude IS NOT NULL) AS has_location,
        COALESCE(t.meaning, CASE i.status WHEN 'went_to' THEN 'done' ELSE 'wish' END) AS meaning,
        COALESCE(t.name, CASE i.status WHEN 'went_to' THEN 'Been There' ELSE 'To Go' END) AS label,
        ARRAY(SELECT c.name FROM public.shared_list_types c WHERE c.list_id = p_source AND c.id = ANY(i.type_ids)) AS categories
      FROM public.shared_list_items i
      LEFT JOIN public.shared_list_statuses t ON t.id = i.status_id AND t.list_id = i.list_id
      WHERE i.id = ANY(v_ids) AND i.list_id = p_source
      AND NOT public.is_moderation_hidden('shared_list_item', i.id, i.added_by)
      AND i.updated_at IS NOT DISTINCT FROM (p_revisions->>i.id::text)::timestamptz
      ORDER BY i.id FOR SHARE OF i
    ) s;
  END IF;

  v_received := COALESCE(jsonb_array_length(v_source_rows), 0);
  v_failed := cardinality(v_ids) - v_received;
  IF p_target IS NULL AND v_failed > 0 THEN
    RAISE EXCEPTION 'Some selected items are unavailable. No shared list was created.' USING ERRCODE = '23514';
  END IF;


  IF p_target IS NULL THEN
    INSERT INTO public.shared_lists (name, user_a, user_b, icon, color, show_location, show_price, show_rating, show_photos)
    VALUES (v_title, v_actor, p_partner, v_icon, v_color, v_location, v_price, v_rating, false)
    RETURNING id INTO v_list;

    INSERT INTO public.shared_list_statuses (list_id, user_id, name, meaning, sort_order)
    SELECT v_list, v_actor, label, meaning, CASE meaning WHEN 'wish' THEN 0 WHEN 'other' THEN 1 ELSE 2 END
    FROM (SELECT DISTINCT left(btrim(r.label), 40) AS label, r.meaning
      FROM jsonb_to_recordset(v_source_rows) AS r(label text, meaning text)) s
    WHERE s.label <> '' AND NOT EXISTS (
      SELECT 1 FROM public.shared_list_statuses t
      WHERE t.list_id = v_list AND lower(btrim(t.name)) = lower(s.label) AND t.meaning = s.meaning
    );

    INSERT INTO public.shared_list_types (list_id, user_id, name, color)
    SELECT v_list, v_actor, name, v_color FROM (
      SELECT DISTINCT left(btrim(category), 40) AS name
      FROM jsonb_to_recordset(v_source_rows) AS r(categories text[]), unnest(r.categories) AS category
      WHERE btrim(category) <> ''
    ) c;
  ELSE
    SELECT * INTO v_dest FROM public.shared_lists WHERE id = p_target FOR UPDATE;
    IF NOT FOUND OR NOT public.is_shared_list_member(p_target, v_actor)
      OR p_partner <> (CASE WHEN v_dest.user_a = v_actor THEN v_dest.user_b ELSE v_dest.user_a END)
      OR v_dest.icon IS DISTINCT FROM v_icon THEN
      RAISE EXCEPTION 'The destination is unavailable or incompatible.' USING ERRCODE = '42501';
    END IF;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(COALESCE(v_source_rows, '[]'))
    AS r(id uuid, name text, apple_place_id text, has_location boolean, meaning text, label text, categories text[])
  LOOP
    -- For existing lists, match Apple identities first. Without two Apple IDs,
    -- match identical saved names only when neither record asserts a location.
    -- Never collapse branches or overwrite an existing collaborator's row.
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

    SELECT id INTO v_status FROM public.shared_list_statuses WHERE list_id = v_list AND meaning = v_item.meaning
      ORDER BY (lower(btrim(name)) = lower(left(btrim(v_item.label), 40))) DESC, sort_order NULLS LAST, id LIMIT 1;
    SELECT array_agg(DISTINCT c.id) INTO v_categories FROM public.shared_list_types c
      WHERE c.list_id = v_list AND lower(btrim(c.name)) = ANY(ARRAY(
        SELECT lower(left(btrim(category), 40)) FROM unnest(v_item.categories) AS category));
    INSERT INTO public.shared_list_items (list_id, added_by, name, apple_place_id, status_id, status, type_ids)
    VALUES (v_list, v_actor, v_item.name, CASE WHEN v_location AND (p_target IS NULL OR v_dest.show_location) THEN v_item.apple_place_id END,
      v_status, CASE WHEN v_item.meaning = 'done' THEN 'went_to' ELSE 'to_go' END, COALESCE(v_categories, '{}'))
    RETURNING id INTO v_new_item;
    INSERT INTO afiyeat_bulk.item_origins (list_id, source_kind, source_item_id, shared_item_id)
      VALUES (v_list, p_kind, v_item.id, v_new_item)
      ON CONFLICT (list_id, source_kind, source_item_id) DO NOTHING;
    v_added := v_added + 1;
  END LOOP;

  v_result := jsonb_build_object('listId', v_list, 'added', v_added, 'alreadyPresent', v_duplicate, 'unavailable', v_failed);
  INSERT INTO afiyeat_bulk.receipts (actor_id, request_id, fingerprint, list_id, result)
    VALUES (v_actor, p_request, v_fingerprint, v_list, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.copy_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,jsonb) TO authenticated;

COMMIT;
