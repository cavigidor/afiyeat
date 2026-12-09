# CP10 Apple Maps release gate

MapKit JS stays the map provider. This file covers what changed, where Apple-derived data is stored and shown,
and what is still uncertain. Apple's licence (Developer Program License Agreement, Attachment 6, as checked by
the PM) lets us keep **Place IDs**. Other Apple map content may be kept only temporarily, and only as far as the
app needs it.

## A. Place IDs: kept
`restaurants.apple_place_id`, `custom_list_items.apple_place_id` and `shared_list_items.apple_place_id` are
unchanged. They are the permanent link to a place.

## B. Shared cache: 7 days → short, configurable (default 1 hour)
- Before: the `apple-maps` function stored every resolved place in `place_cache` for **7 days**, shared by everyone.
- Now:
  - Retention is set by `APPLE_PLACE_CACHE_HOURS` (default **1**, maximum 24; **0 = no shared cache at all**).
  - Reads only use rows fetched within that window, whatever expiry an older row carries.
  - The one-hour default exists only so a list or map that's open doesn't ask Apple again for every pin while
    someone scrolls. There's no operational need for anything longer, and no allowance for it was established.
  - The client keeps a 30-minute in-memory copy. It's never written to disk, and it belongs to the signed-in
    account: it empties when the account changes and on relaunch.
- **No production rows are deleted.** Rows already in the cache keep their 7-day expiry. The existing daily
  purge removes them as they lapse, at most 7 days after deployment.

## C. Access
| Who | Before | After (`apple_maps_cache_access.sql` + function deploy) |
|---|---|---|
| Signed out | Read `place_cache` directly (all unexpired rows) | **No direct access.** Shared previews still work (`get_shared_preview` is a definer function; tested). They show the sharer's own text and no Apple address for Apple-only places. |
| Signed in, direct table | Whole `place_cache`, plus the deprecated, never-expiring `apple_place_cache` (drizzle 0002, still on production per main's journal) | **No direct access to either** (revoke only; rows kept) |
| Signed in, `apple-maps` resolve | Any ID someone had saved anywhere; no sign-in check | **Sign-in required**, and limited to IDs the caller can already see on a saved record (`apple_place_ids_visible`, row-level security through the caller's own session). At most 200 IDs per call. |
| Explore (`get_explore_places`) | Community places with cached details | Unchanged. It's a definer function, signed-in only, and returns only places with a "been there" visit. Details now last 1 hour, not 7 days. |

Tests: `tests/appleMapsCacheAccess.db.test.ts` (9), `tests/appleMapsClient.test.ts` (4).

## D. Where Apple-derived details are shown
- **List cards** (My Restaurants grid and rows, custom list cards, Lists V2 grid, Friends, Public profile,
  shared lists) now show **only the address the person typed**. `cardAddress()` hides any address that came
  from Apple.
- **When a place is opened** (Lists V2 item sheet, public restaurant page), the Apple address appears with a
  **compact Apple map** (`CompactPlaceMap`, MapKit JS with Apple's attribution). It is resolved on demand,
  through the same signed-in, visible-only path.
- **Full-screen maps** (My Restaurants, lists, Friends, Explore) still place pins from Apple coordinates. These
  are Apple data shown on Apple's own map. Explore's place cards and preview sheets sit beside that map, so they
  were left as they are.

## Historically stored Apple-derived fields (inventory)
| Where | What | Since | Status |
|---|---|---|---|
| `apple_place_cache` (drizzle 0002) | name, address, coordinates, phone, website, categories, raw JSON. **No expiry.** | Oct 2026, deprecated in 0003 | Access closed by the proposal. **Rows remain.** Dropping the table is a destructive clean-up and needs separate approval. |
| `place_cache` | name, address, coordinates, category, country | 0003 | Expires (7 days, now 1 hour). Purged daily. |
| `restaurants` / `custom_list_items` / `shared_list_items`: `address`, `latitude`, `longitude` on rows that also have `apple_place_id` | Could be Apple copies from builds before the "ID only" save rule, or the person's own edits. The table doesn't say which. | Before the Apple-ID-only save | Unknown. Counted read-only below. |
| `restaurants.category` / `custom_list_items.category` from an Apple search | Apple's category key (for example `Restaurant`) | Quick Save and search | Also used as the person's category. Ambiguous. |
| `apple_maps_usage`, `apple_maps_daily_calls` | Call counts only | 0002/0003 | Not Apple content |

Read-only counts for the owner to run (a provenance-aware clean-up would come only after these numbers and a
decision):
```sql
begin read only;
select 'apple_place_cache rows' k, count(*) from public.apple_place_cache          -- skip if the table is gone
union all select 'place_cache older than 1h', count(*) from public.place_cache where fetched_at < now() - interval '1 hour'
union all select 'restaurants with apple id + stored pin', count(*) from public.restaurants where apple_place_id is not null and latitude is not null
union all select 'restaurants with apple id + stored address', count(*) from public.restaurants where apple_place_id is not null and address is not null
union all select 'list items with apple id + stored pin', count(*) from public.custom_list_items where apple_place_id is not null and latitude is not null
union all select 'shared items with apple id + stored pin', count(*) from public.shared_list_items where apple_place_id is not null and latitude is not null;
rollback;
```
A possible future approach, for approval and not implemented: for rows with an Apple ID whose stored address
exactly matches Apple's current address, clear the copy and keep the ID. Rows the person edited would be left
alone.

## Remaining uncertainty
- **Whether a 1-hour shared cache is acceptable** to Apple at all, versus no shared cache. Setting
  `APPLE_PLACE_CACHE_HOURS=0` removes it with no code change, at the cost of more Apple calls.
- **Explore cards** show Apple addresses next to the Apple map. We think that counts as display on Apple's map,
  but it's a judgement call.
- **Signed-out shared previews** no longer show an Apple address for Apple-only places. Nothing breaks, but
  there's less detail.
- **The historic row copies** above can't be told apart from user edits without the counts and a decision.
- This is an engineering reading of the licence, not legal advice.
