# Apple Maps: release configuration, zero-cache verification, surface audit and retention plan (CP15 final)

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

## Surface audit (CP15 final): where Apple-derived information appears

"Apple-derived" includes names, addresses, categories and pins that came from Apple Maps — **also when copied
into a saved row**. Saving a copy doesn't make it the person's own text.

| Surface | What's shown | With a map / attribution | CP15 change | Evidence |
|---|---|---|---|---|
| Explore map + place preview | Name, category, address, pin | On the Apple map ("Place details from Apple Maps") | — | `PlacePreview.tsx` |
| Explore list view | Name, category | Row opens the place on the map; no address | — (CP15 prelim) | `Explore.tsx` |
| Explore place sheet, list item sheet, public restaurant page, Afiyeat Picks item | Address and details | Compact Apple map (`CompactPlaceMap`) | Picks: details per viewer; offline told apart | `picksCp15.test.tsx` |
| **Search tab → places (text-only list)** | **Name only** (+ emoji) | "Results from Apple Maps"; tap → save | **Address and category removed** | `appleMapsPresentation.test.tsx` |
| Add-place pickers (Add item, Quick add, shared-list add, My Restaurants add) | Name + address while choosing | "Results from Apple Maps" | Attribution added; address kept (see uncertainty 1) | same |
| Quick Save sheet | The place's name | Opened from a map/search result | — | `QuickSaveSheet.tsx` |
| Item editors | Fields the person typed; an Apple-picked place stores only its Apple ID | Details appear in the item sheet with a map | — | `placeColumnsForSave` |
| List cards (all lists, profiles, shared lists) | Only addresses the person typed | — | — (CP10) | `appleMapsClient` tests |
| Official Afiyeat Picks | Name, editorial note; Apple details only when an item is opened | Compact map | Details cached per viewer | `picksCp15.test.tsx` |
| My Passport | Counts; countries/cuisines/origins from details the person entered | — | — | not Apple-derived |
| **Surprise Me** | Name, list, status, details the person entered | View item → item sheet with map | **Saved address removed** | `surprise.test.tsx` |
| Signed-out shared previews | Sharer's own text; no Apple address for Apple-only places | — | — (CP10) | DB test |
| Saved place markers | Own saves; Apple pins resolved on demand | On the map | — | `mySaved.ts` |
| Home-area label (Profile/Activity) | Area name derived from an address | — | — | uncertainty 2 |

## Account isolation, server checks, discovery (re-reviewed in CP15)
- **Temporary in-memory caching is still needed:** without it, Explore would re-request every Apple-only
  community place on each pan (quota). Kept at 15 minutes, 500 places, per account, deleted on expiry, emptied on
  sign-out / account switch; late answers for another account are discarded (`appleMapsClient.test.ts`).
- **Query caches keyed per viewer:** Picks place details now include the viewer (`['official-item-place', uid, id]`).
- **Server-side visibility:** `apple_place_ids_visible` (signed-in only; own rows, RLS-visible rows, Explore places,
  published Picks); fails closed (`appleMapsResolve.test.ts`, `officialCollections.db.test.ts`).
- **Shared-list previews / community discovery:** unchanged, through definer functions; no Apple address for
  Apple-only places signed out.
- **Quota / network failure:** partial results with `limited: true`; saved names shown without those pins; no retry storm.

## Licensing uncertainties (explicit — PM / owner decision)
1. **Pickers show Apple addresses as plain text while choosing a place.** Needed to tell branches apart; attributed
   "Results from Apple Maps". Whether a picker list without a map is acceptable under the Apple Maps terms is not
   confirmed. Option if not: show a compact map of the highlighted result inside the picker (small UI change).
2. **Home-area label** (an area name taken from a saved address) appears without a map.
3. **Historical copies:** item rows saved before CP10 may hold Apple-derived addresses/pins/categories without a
   record of where they came from; they're shown only in places that already show the person's typed addresses
   (list cards). Whether those legacy copies may be kept and shown is not confirmed (plan below).
4. **Apple category names** used to choose a preset (never shown as text in lists) — believed fine, not confirmed.
5. **Saved place names** copied from Apple are shown in the person's own lists (as their entry's title) away from a
   map. This is how every list app works and was accepted in earlier checkpoints; still worth confirming.

**Real MapKit search on the iPhone remains a mandatory acceptance test** (acceptance section 2): the demo build
uses a fake MapKit and proves nothing about the real service.

## Provenance-aware historical retention plan (proposal — nothing is deleted)
Read-only counts: preflight section 12 (`PREFLIGHT_READONLY.sql`) splits rows into *Apple ID present*, *Apple ID +
stored address*, *Apple ID + stored pin*, and *typed address without an Apple ID*.

| Class | Provenance | Proposed handling | Needs |
|---|---|---|---|
| Apple Place IDs | Permitted permanent identifiers | **Keep** | — |
| `place_cache` rows | Apple-derived, temporary | No action: no new rows at `APPLE_PLACE_CACHE_HOURS=0`; the existing daily purge removes them within 7 days of `apple-maps` redeploy. | — |
| Legacy `apple_place_cache` | Apple-derived, never expires, unused since migration 0003 | Access closed (step 8). Later: drop **after** a verified backup. | Separate approval |
| Rows **without** an Apple ID (typed name/address) | The person's own content | **Keep, untouched** | — |
| Rows **with** an Apple ID **and** a stored address/pin | Unknown: could be Apple's copy or the person's later edit | **Keep, untouched for launch.** Not shown on list cards (CP10). Later option: when an item is next edited, record whether the address was typed (a provenance flag on save), and only then consider clearing copies that exactly match Apple's current answer and were never edited. | Schema change + approval; not for 1.1 |
| User-created names, notes, ratings, photos, statuses, dates | The person's own | **Never touched** | — |

No production records or cache data are deleted by this release.
