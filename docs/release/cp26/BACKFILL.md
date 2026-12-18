# CP26 · Geographic backfill: owner-only dry run, approval, apply and revert

The backfill fills only empty geographic fields of existing items, using the same rules as autofill. Nothing in this document has been run against production, and nothing has been sent to an AI provider.

**Held until approval:** no backfill is applied until the PM and the owner approve a dry-run report and the affected-account scope. The first dry run covers **only the owner's own items**, from the authorized protected backup, on the owner's Mac. No other account's data is exported.

## 1. Owner-only dry run from the protected backup (Mac)

Needs Postgres 15+ binaries (for example `brew install postgresql@16`), node, and this branch checked out.

1. Put the owner's account id in a file inside the protected backup folder, for example `owner-id`, with `chmod 600`. Never type it into a command line or a chat.
2. Run:

   ```
   PG_BIN=$(brew --prefix postgresql@16)/bin \
   scripts/geo/owner-dry-run-from-backup.sh <protected backup file> <protected folder>/owner-id <protected folder>/geo-dry-run-<date>
   ```

What the script does:
- **Throwaway database:** it starts a temporary Postgres on 127.0.0.1 in a private temporary folder and restores the backup into it. The backup file itself is only read.
- **Owner-only export:** it runs `scripts/geo/export-owner-eligible.sql` in a **read-only** transaction with the owner's id. Only that account's eligible items leave the database: id, preset, name, the geographic field and, for wines, producer, label name and vineyard. Never notes, ratings, photos, addresses, coordinates, Apple Place IDs or emails. The account appears only as a salted hash.
- **Rules-only dry run:** it runs `scripts/geo/backfill-dry-run.ts`, the same rules as in-app autofill, with no AI and no network.
- **Cleanup:** it deletes the throwaway database, whatever happened, and prints counts only.
- **Refusals** (`owner-dry-run.ts`):
  - any database not on this machine, or one that looks hosted (Supabase, poolers and the like);
  - an output folder inside the repository or readable by other accounts;
  - an owner file that isn't exactly one account id.

It writes, all `0600`, into the output folder:

| File | Contents |
|---|---|
| `report.md` / `report.json` | Per preset: eligible, already set, high-confidence proposals, ambiguous, unresolved; the snapshot time; the AI estimate. Counts only. |
| `proposals.json` | Item kind, id, field, proposed label, reason, a fingerprint (md5) of the name it was classified from, the classifier version and the snapshot time. No names. |
| `review.md` | The owner's own item names beside each proposal, for the owner to read. Keep it in the protected folder. |
| `export.json` | What the export returned (owner's items only). |

**Snapshot time.** This is the latest save found in the exported data. The data cannot be newer than that, so anything saved after it is detected at apply time and skipped.

**Buckets in the report:**
- **Ambiguous:** the item names two or more different places, such as "Kenya Ethiopia". It is never proposed.
- **Unresolved:** nothing in the item names a place, such as "Pinot Noir" or "House espresso". It is never proposed: there is no inference from a product type.
- **Already set:** never changed. That includes legacy text such as "Italian".

The synthetic example, 42 invented items, is in [dry-run-synthetic/report.md](dry-run-synthetic/report.md). The whole workflow, from a `pg_dump` of a synthetic database through the owner-only export, is rehearsed by `supabase/tests/geo-backfill/run.sh`.

## 2. Approval
The PM and the owner review `report.md`, and `review.md` if wanted. They then approve, in writing:
1. the account scope (for this first run: the owner's account only);
2. the classifier version shown in the report;
3. the run id, a new UUID.

Anything not approved is dropped from `proposals.json` before the next step. A dry run of any other account needs its own approval, and a separate export query; this one is owner-only by construction.

## 3. Install the backfill schema (separately approved)
`db/proposals/cp26_geo_backfill.sql`, with its rollback in `cp26_geo_backfill_rollback.sql`.
- It adds the private schema `afiyeat_geo`, with no grants to `anon` or `authenticated`.
- It does not change any existing table, policy or function.
- It needs Path A step 4 (`restaurant_owner_values`) to have been applied.
- It is not part of the Path A package and must not be added to it.

## 4. Generate the apply file (changes nothing)
Run:

```
npx tsx scripts/geo/backfill-apply-sql.ts <proposals.json> <run>.sql --run <uuid> --scope "<approved scope>" --approved-by "<PM, owner>"
```

The generator refuses:
- a plan made by another classifier version than the app's current rules (stale classification: re-run the dry run);
- a snapshot older than 7 days (`--max-age-days`) or in the future;
- malformed ids, fields or name fingerprints;
- duplicates;
- a run with no approved scope.

The file records the run with its snapshot time, calls `afiyeat_geo.apply_change` once per approved proposal inside one transaction, and ends with a count of outcomes.

## 5. Apply (operator, only after approval)
Run the reviewed file as `postgres`.

**Guarantees, enforced by the database rather than the operator** (tested on PGlite and in real two-connection races on Postgres 16)
- **Never replace:** a field that has a value is recorded as `has_value` and left alone. The check is repeated atomically in the write itself, so a value the person saves at the same moment always wins.
- **Stale items are skipped:**
  - an item renamed since it was classified (its name no longer matches the fingerprint);
  - an item whose details were saved after the snapshot, even to clear the field on purpose.
  Both are recorded as `stale`, and nothing is written.
- **Field must exist:** a field the list doesn't have, or that the person hid, is recorded as `no_field`.
- **Missing items:** a deleted item is recorded as `missing`.
- **Once only:** each item's field is processed once, ever. Running the file again, or any later run, returns `already_processed`.
- **Nothing else changes:** other details on the item are untouched, and no notification or activity entry is created.
- **Passport effect (for the approvers):** a filled value counts in My Passport and My World like one the person chose. The next time they open the app it can complete a related cuisine, origin, wine-region or travel achievement. That achievement is related to the item, never an unrelated badge. A multi-country region never counts as a country. Alcohol exclusions are unchanged. If unlocks from backfilled values are not wanted, narrow the scope before approval.

## 6. Revert
Run:

```sql
SELECT * FROM afiyeat_geo.revert_run('<run uuid>');   -- returns (reverted, kept_changed)
```

- **What it removes:** a value the run wrote, only if the item's details row is exactly as the backfill left it (same row version, same value).
- **What it keeps:** anything saved since by the person, including re-choosing the same place, or editing another detail of the item. It is kept and recorded as `kept_changed`. A revert running at the same moment as the person's save waits for it, then keeps it.
- **Removing the schema:** `cp26_geo_backfill_rollback.sql` drops it, but refuses while any run still has applied changes.

## AI usage and cost (only if separately approved)
The dry run and the backfill use no AI. If the owner later wants AI suggestions for the ambiguous and unresolved items:
- **Function:** the proposed `classify-geography` function would be deployed separately (see README).
- **Results are suggestions:** they would go through the same dry-run, approval and apply steps, never straight into accounts. Each must cite the item's own words, list no alternative, and name an exact catalog place of the right kind (`src/lib/geo/aiValidate.ts`).
- **What is sent:** the preset and name only (plus producer, label name and vineyard for wines). Sending existing private item data to an AI provider needs its own approval.

**Estimate per item:** about 620 input tokens (the CP26.1 prompt with examples, plus the item) and 60 output tokens, at list prices on 17 Dec 2026:

| Model | Input / output per 1M tokens | Cost per 1,000 items |
|---|---|---|
| `google/gemini-2.5-flash` (the function's default) | $0.30 / $2.50 | ≈ $0.34 |
| `google/gemini-2.5-flash-lite` | $0.10 / $0.40 | ≈ $0.09 |

The synthetic run's 13 such items come to about $0.004 or $0.001 respectively. The function calls models through Lovable's AI gateway, whose charges may differ from Google's list prices; check the workspace's AI usage terms before approving.
