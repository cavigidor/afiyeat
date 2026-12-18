# CP26 · Geographic backfill: dry run, approval, apply and revert

The backfill fills only empty geographic fields of existing items, using the same rules as autofill. Nothing in this document has been run against production.

**Held until approval:** no production backfill runs until the PM and the owner approve a production dry-run report and the affected-account scope. The same applies to the export that the dry run needs.

## Prerequisites
- **The Path A release package is applied.** Step 4 (`my_restaurants_cuisine.sql`) creates `restaurant_owner_values`, and step 3a keeps hidden values. The backfill is not part of that package and must not be added to it.
- **The backfill proposal is reviewed and installed separately.** That is `db/proposals/cp26_geo_backfill.sql`, with its rollback in `cp26_geo_backfill_rollback.sql`.
  - It adds the private schema `afiyeat_geo`, which has no grants to `anon` or `authenticated`.
  - It does not change any existing table, policy or function.

## 1. Export (read-only, run by the owner)
This step needs approval, because the export contains item names. Where it runs:
- **Machine:** the owner's Mac.
- **Output:** written into the protected backup folder, never into the repository or chat.
- **Database:** against the production backup, or read-only against production.

What the export includes and leaves out:
- **Includes:** only the item id, a salted hash of the account, the preset, the name, and the permitted details.
- **Leaves out:** notes, ratings, photos, addresses, coordinates, Apple Place IDs and emails.

```sql
-- Run in psql. Set a one-off salt so accounts are counted, not identified: \set salt '<random>'
WITH geo_lists AS (
  SELECT l.id, l.user_id,
         CASE l.icon WHEN '🍽️' THEN 'restaurants' WHEN '🫘' THEN 'coffee_beans' WHEN '🍷' THEN 'wines' WHEN '🌍' THEN 'travel' END AS preset
    FROM public.custom_lists l
   WHERE l.icon IN ('🍽️', '🫘', '🍷', '🌍')
), keyed AS (
  SELECT g.*, CASE g.preset WHEN 'restaurants' THEN 'c_cuisine' WHEN 'coffee_beans' THEN 'c_origin' WHEN 'wines' THEN 'c_region' ELSE 'c_country' END AS key
    FROM geo_lists g
)
SELECT json_agg(r) FROM (
  -- List items whose list has the preset's field, defined and not hidden.
  SELECT 'list_item' AS kind, i.id, md5(:'salt' || i.user_id::text) AS account, k.preset, i.name,
         jsonb_strip_nulls(jsonb_build_object(
           k.key, v."values" -> k.key,
           'c_wine_name', CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_wine_name' END,
           'c_producer',  CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_producer' END,
           'c_vineyard',  CASE WHEN k.preset = 'wines' THEN v."values" -> 'c_vineyard' END)) AS "values"
    FROM keyed k
    JOIN public.custom_list_owner_settings s ON s.list_id = k.id
    JOIN public.custom_list_items i ON i.list_id = k.id
    LEFT JOIN public.custom_list_item_owner_values v ON v.item_id = i.id
   WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(s.fields) d
                  WHERE d ->> 'key' = k.key AND d ->> 'type' = 'text' AND COALESCE(d ->> 'hidden', 'false') <> 'true')
  UNION ALL
  -- My Restaurants places that are restaurants (not cafés or bars, by Apple category only).
  SELECT 'restaurant', r.id, md5(:'salt' || r.user_id::text), 'restaurants', r.name,
         jsonb_strip_nulls(jsonb_build_object('c_cuisine', o."values" -> 'c_cuisine'))
    FROM public.restaurants r
    LEFT JOIN public.restaurant_owner_values o ON o.restaurant_id = r.id
   WHERE COALESCE(r.category, '') NOT IN ('Cafe', 'Nightlife', 'Brewery', 'Winery', 'Distillery')
) r;
```

The approved scope may narrow this export, for example to named accounts or a single preset. The `WHERE` clauses are where to do that.

## 2. Dry run (local, offline)
Run:

```
npx tsx scripts/geo/backfill-dry-run.ts <export.json> <out-dir> --label "production backup <date>"
```

What the dry run does:
- **Rules:** it uses `src/lib/geo/classify.ts`, the same code as in-app autofill (classifier `cp26-rules-1`).
- **No outside calls:** it calls no AI and contacts no server.

It writes three files:

| File | Contents | Contains names? |
|---|---|---|
| `report.md` / `report.json` | Per preset: eligible items, already set (and how many of those map to a place), high-confidence proposals, ambiguous, unresolved; the number of accounts; the estimated AI usage and cost if the remaining items were later sent for AI suggestions | No |
| `proposals.json` | item kind, id, field, proposed label and reason | No names, but item ids. Keep it in the protected folder. |

What counts as what:
- **Ambiguous:** the item names two or more different places, such as "Kenya Ethiopia". It is never proposed.
- **Unresolved:** nothing in the item names a place, such as "Pinot Noir" or "House espresso". It is never proposed: there is no inference from a product type.
- **Already set:** never changed. That includes legacy text such as "Italian".

The synthetic example, 42 invented items, is in [dry-run-synthetic/report.md](dry-run-synthetic/report.md).

## 3. Approval
The PM and the owner review `report.md`, plus a sample of `proposals.json` if wanted. They then approve, in writing:
1. the account scope;
2. the classifier version;
3. the run id, a new UUID.

Anything not approved is dropped from `proposals.json` before the next step.

## 4. Generate the apply file (changes nothing)
Run:

```
npx tsx scripts/geo/backfill-apply-sql.ts <proposals.json> <run>.sql --run <uuid> --scope "<approved scope>" --approved-by "<PM, owner>"
```

The file:
- records the run;
- calls `afiyeat_geo.apply_change` once per approved proposal, all inside one transaction;
- ends with a count of outcomes.

The generator refuses malformed ids and fields, duplicates, and a run with no approved scope.

## 5. Apply (operator, only after approval)
Run the reviewed file as `postgres`, for example in the Lovable SQL editor.

**Guarantees, enforced by the database rather than the operator**
- **Never replace:** a field that has a value is recorded as `has_value` and left alone.
- **Field must exist:** a field the list doesn't have, or that the person hid, is recorded as `no_field`.
- **Missing items:** a deleted item is recorded as `missing`.
- **Once only:** each item's field is processed once, ever. Running the file again, or any later run, returns `already_processed`.
- **Nothing else changes:** other details on the item are untouched, and no notification or activity entry is created.
- **Passport effect (for the approvers):** a filled value counts in My Passport and My World like one the person chose, so the next time they open the app it can complete a related cuisine, origin, wine-region or travel achievement. That achievement is related to the item, never an unrelated badge. Alcohol exclusions are unchanged. If unlocks from backfilled values are not wanted, narrow the scope before approval.

## 6. Revert
Run:

```sql
SELECT * FROM afiyeat_geo.revert_run('<run uuid>');   -- returns (reverted, kept_changed)
```

- **What it removes:** every value the run wrote that is still exactly as written.
- **What it keeps:** a value the person has since changed is theirs. It is kept and recorded as `kept_changed`.
- **Removing the schema:** `cp26_geo_backfill_rollback.sql` drops it, but refuses while any run still has applied changes.

## AI usage and cost (only if separately approved)
The backfill itself uses no AI. If the owner later wants AI suggestions for the ambiguous and unresolved items:
- **Function:** the proposed `classify-geography` function would be deployed separately (see README).
- **Results are suggestions:** they would go through the same dry-run, approval and apply steps, never straight into accounts.
- **What is sent:** the preset and name only (plus producer, label name and vineyard for wines).

**Estimate per item:** about 420 input tokens (system prompt plus item) and 40 output tokens, at list prices on 17 Dec 2026:

| Model | Input / output per 1M tokens | Cost per 1,000 items |
|---|---|---|
| `google/gemini-2.5-flash` (the function's default) | $0.30 / $2.50 | ≈ $0.23 |
| `google/gemini-2.5-flash-lite` | $0.10 / $0.40 | ≈ $0.06 |

The synthetic run's 13 such items come to about $0.003 or $0.001 respectively. The function calls models through Lovable's AI gateway, whose charges may differ from Google's list prices; check the workspace's AI usage terms before approving.
