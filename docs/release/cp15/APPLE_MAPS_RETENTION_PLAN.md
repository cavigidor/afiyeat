# Apple Maps: release configuration, zero-cache verification and retention plan (CP15)

**PM decision:** launch without a persistent shared Apple Maps cache. MapKit JS stays the map provider, and
Apple Place IDs stay permanent.

## Release configuration
- **Server (`apple-maps` function):** `APPLE_PLACE_CACHE_HOURS` defaults to **0**. A missing, empty,
  non-numeric, zero or negative value also means 0. Only a valid positive number (at most 24) would turn a
  cache on, and that would need a separate decision.
  - With 0, the function never reads or writes `place_cache`. Tested in `tests/appleMapsResolve.test.ts`.
- **App (in memory only):**
  - Details are kept for 15 minutes, for the signed-in account only, and capped at 500 places.
  - Expired entries are **deleted**, not just skipped.
  - Sign-out or an account switch empties the copy immediately, through the auth listener and through `signOut`.
  - A request that finishes after the account changed is thrown away. Tested in `tests/appleMapsClient.test.ts`.
  - Nothing is written to disk.
- **Who can look up details:** signed-in people only, and only for places they can already see in the app.
  That means saved records row-level security lets them read, plus places on their own Explore map (the same
  rules as Explore: blocks and moderation apply).
  - If that visibility check is unavailable or fails, nothing is looked up (fail closed). Tested in `tests/appleMapsResolve.test.ts`.
- **Direct table access:** nobody (signed in or out) can read `place_cache` or the legacy `apple_place_cache`
  directly (`apple_maps_cache_access.sql`). Previews and Explore still work through their definer functions.
  Tested in `tests/appleMapsCacheAccess.db.test.ts`.

## Zero-cache verification
| Feature | Where its data comes from with no cache | Result | Evidence |
|---|---|---|---|
| Community-place discovery (`get_discovery_places`, older `get_explore_places`) | Saved rows: name, any stored pin and address; Apple details looked up on demand for places on the caller's Explore | Works. Places saved by Apple ID only have no pin until looked up. | DB test "with no cache rows at all…" |
| Afiyeat ratings | `restaurants.rating` aggregates | Unaffected | Same test (`avg_rating` = 9) |
| Saved map markers | The person's own saved rows, plus on-demand lookup of their own Apple-ID-only saves (`mySaved.ts`) | Works (own data is always visible) | Visibility tests |
| Restaurant lists, Travel and Things to Do lists | Saved rows. Cards show only addresses the person typed; Apple details appear when an item is opened, with a compact Apple map | Works | `appleMapsClient` tests; screens unchanged |
| Shared-list previews (signed out) | `get_shared_preview` (definer), the sharer's own text | Works; no Apple address for Apple-only places | DB test "signed-out shared previews still work" |
| Opening saved places | On-demand lookup, then `CompactPlaceMap` | Works | Item sheet, public restaurant, Explore place sheet |
| Explore list view | Category only. The address was removed, so Apple data isn't shown without its map; tapping a row opens it on the map. | Changed by design | `Explore.tsx` |

`get_explore_places` and `get_discovery_places` still `LEFT JOIN place_cache`. With no new rows they fall back to
saved data. Rows written before the change keep being joined until they expire (at most 7 days after
`apple-maps` is redeployed). The daily `purge-expired-place-cache` job then deletes them, as it does today.
Removing the join is unnecessary and was left alone so those functions don't change.

## Request counts (measured from the code paths)
Each Apple Maps Server API place lookup handles up to **20 IDs**. One resolve request handles up to **200 IDs**,
so at most **10 Apple calls**. Calls count against Afiyeat's cap of 20,000 a day, which is kept below Apple's
25,000-a-day service quota (shared with MapKit JS).

| Action | Apple calls |
|---|---|
| Open a saved place | ≤ 1 (0 if looked up in the last 15 minutes) |
| Open a list of N Apple-ID-only items | ⌈N / 20⌉, once per 15 minutes |
| Open Explore with C community places that have no stored pin | ⌈C / 20⌉, at most 10 per request, once per 15 minutes per person |
| Signed-out shared preview | 0 |
| Place search (unchanged) | 1 per search |

Example: 150 Apple-only community places means 8 Apple calls when Explore opens, and none again for 15 minutes.
At that size, 20,000 calls a day covers about 2,500 Explore openings a day. The map tiles are MapKit JS and
don't count here.

**When the quota runs out**, the function returns what it has already resolved, with `limited: true`, and lists
the rest as missing. The app shows saved names without those pins. It doesn't show an error and doesn't retry.
Tested ("quota reached part-way").

No bulk prefetching: lookups happen only for the screen being shown. Explore is the one bulk case, because the
map has to know where community places are. Its limits are the 200-ID cap per request and the 15-minute memory.

## Where Apple-derived information is shown with an Apple map
- The Explore map and its place preview sit on the map itself.
- The Explore place sheet, list item sheet and public restaurant page each have a compact map (`CompactPlaceMap`, 144 px high, full width). This also holds at 320 px.
- List cards (My Restaurants, custom lists, Lists V2, Friends, public profiles, shared lists) show only addresses the person typed.
- **Still open:**
  - Place-search pickers while adding a place, and Search results, show Apple's address so people can tell same-named places apart.
  - Home tiles show an area name taken from the address.

  These are pickers or short summaries, not Apple data being displayed on its own, but whether that's acceptable is a licence judgement. Adding a compact map to the pickers is a small change if the PM wants it.

## Historical data
- `restaurants`, `custom_list_items` and `shared_list_items` (`address`, `latitude`, `longitude`, `category`): no reliable record of whether a value came from Apple or the person. **Left as they are.** Rows the person edited and copies made from Apple can't be told apart, so nothing is cleared.
- All user-created names, notes, ratings, photos, categories and history are untouched.

## Retention and clean-up plan (each step needs separate approval)
Run the counts first (read only):
```sql
begin read only;
select 'apple_place_cache rows' k, count(*) from public.apple_place_cache   -- skip if step 1 shows it's gone
union all select 'apple_place_cache oldest', extract(epoch from now() - min(fetched_at))::bigint from public.apple_place_cache
union all select 'place_cache rows', count(*) from public.place_cache
union all select 'place_cache already expired', count(*) from public.place_cache where expires_at <= now()
union all select 'restaurants: apple id + stored pin', count(*) from public.restaurants where apple_place_id is not null and latitude is not null
union all select 'list items: apple id + stored pin', count(*) from public.custom_list_items where apple_place_id is not null and latitude is not null
union all select 'shared items: apple id + stored pin', count(*) from public.shared_list_items where apple_place_id is not null and latitude is not null;
rollback;
```
1. **`place_cache`:** nothing to do. After `apple-maps` is redeployed it gets no new rows, and the existing daily purge empties it within 7 days.
   - Optional (approval needed): `update public.place_cache set expires_at = now()` makes the next purge remove the rows straight away. That is a data change, so it isn't in any release file.
2. **`apple_place_cache`** (legacy, never expires, unused since migration 0003): access is closed by `apple_maps_cache_access.sql`.
   - Proposed clean-up (approval needed): after a backup, `drop table public.apple_place_cache;`.
   - Every row in it is Apple-derived and none of it is user content; it is confirmed unused (no code path reads or writes it since 0003).
3. **Item-row copies:** no action without provenance.
   - Possible later rule (needs approval): for a row with an Apple ID whose stored address **exactly** matches what Apple returns today, and that wasn't edited after saving, clear the copy and keep the ID.
   - It needs an edit timestamp per field, which we don't have today, so it isn't proposed for launch.
