# Apple Maps - CP9 release review

Code reviewed: `src/lib/mapSearch.ts`, `src/lib/appleMaps.ts`, `src/components/maps/PlaceMap.tsx`,
`src/pages/Explore.tsx`, `supabase/functions/apple-maps/index.ts`, migrations `20261008120000/130000/140000`.
Nothing was changed in CP9; this records what the code does and what is still open.

## What the code does (confirmed from the code and tests)
| Area | Behaviour |
|---|---|
| Search on the map (Explore) | MapKit JS `PointsOfInterestSearch` for the visible region with a `PointOfInterestFilter` per chip; `Search` for typed queries; `Geocoder` for area names. Results outside the chip's categories are dropped. Tests: `tests/mapSearch.test.ts`, `tests/exploreMapFirst.test.tsx`. |
| Category mapping | One fixed list of Apple POI categories per preset chip (`src/lib/exploreFilters.ts`), checked against Apple's MapKit JS category list in CP4. |
| Server search and details | `apple-maps` Edge Function: `search` (signed-in only), `resolve` (place details by ID), `mapkit-token` (1-hour MapKit JS token, origins limited to afiyeat.com, Lovable previews and `capacitor://localhost`). Daily call cap 20,000 under Apple's 25,000 free quota. |
| What is stored | Lists and My Restaurants store the **Apple Place ID** permanently. Name/address/coordinates/category are fetched and kept in `public.place_cache` for **7 days** (`CACHE_TTL_DAYS`), hidden by RLS once expired, purged daily by `purge-expired-place-cache`. Items also keep any address the person typed themselves. |
| Attribution | Maps are MapKit JS maps, which carry Apple's logo and Legal link. Place previews from search say "Place details from Apple Maps". The Privacy and Terms pages name Apple Maps. |
| Failures | Token or script failure: the map shows a failed state with a retry (`PlaceMap`); search failure: "Couldn't search right now…" with retry; no results: an empty area, not an error; location denied: `LocationDeniedDialog` with Settings link (fixed in CP8) and search by place/area still works. Quota exhausted: details "unavailable", items fall back to their own text. |

## Open licensing questions (owner/PM decision; not legal advice)
1. **Retention of Apple data.** Apple's terms for Apple Maps Service data (as quoted from an earlier version of the agreement in Apple's developer forums) allow caching only "on a temporary and limited basis solely to improve the performance". Whether a **shared, 7-day** server cache qualifies is **not established**; nothing in Apple's documentation we found says 7 days is permitted. Options, in increasing safety: keep 7 days; shorten (e.g. 24 h); make the server cache per-request only and rely on the app's in-memory cache. Each costs more Apple calls. Check the current Apple Developer Program License Agreement (MapKit / Apple Maps Server API attachments) before release.
2. **Corresponding map.** The same terms say Apple data displayed on a map must be on an Apple map - satisfied (all maps are MapKit JS). Lists, cards and previews also show Apple-derived names/addresses **without** a map. Whether text-only display needs an adjacent map or attribution should be confirmed; low-cost mitigation if needed: the existing "Place details from Apple Maps" line on list/detail views.
3. **Signed-out readability of the cache.** `place_cache` is readable by `anon` (unexpired rows). It holds no user data, so this is not a privacy issue, but it lets anyone read Apple-derived data in bulk without a map. Restricting `SELECT` to `authenticated` would not affect any signed-out screen we found (they use `get_shared_preview` / `custom_list_anonymous_view`); left unchanged pending decision 1.
4. **Place ID storage** is the pattern Apple's APIs are built for (lookup by ID); permanent storage of IDs is assumed acceptable but should be confirmed with decision 1.

No production cache rows or credentials were touched.

## Still physical-only (cannot be verified here)
- Real MapKit JS token, search and tiles in the iOS WebView (`capacitor://localhost` origin).
- Location prompt, denial and Settings link on a real iPhone.
- Map gestures, Search this area, chip changes and preview sheets on device.
