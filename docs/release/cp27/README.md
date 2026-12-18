# CP27 — Google Maps list import, export and migration

Branch `feat/cp27-google-maps-portability`, stacked on CP26 (`feat/cp26-passport-geography` @ `c40c2c4`).
No migration, no Edge Function, no new credential, no Google API call, no OAuth permission, no production change.

## What works today

| Direction | How | Official Google mechanism |
|---|---|---|
| **Google Maps → Afiyeat** | Lists › New list › **Import from Google Maps** (or `/my-lists?import=google`). Choose the Google Takeout `.zip` (or one list's `.csv`), choose lists, review, import. Pasting Google Maps links also works. | Google Takeout "Saved" export, read on the phone. |
| **Afiyeat → Google Maps** | List ••• › **Export to Google Maps** (selects the whole filtered list for review), or select items › **Open in Google Maps**. The person opens each link and saves in Google Maps with Google's own Save button. | Maps URLs: `map_action=shortlist` (≤ 20 genuine Place IDs) and `search/?api=1`. |

There is no official way to read or write a person's Google Maps lists directly, so Afiyeat never claims a place
was saved in Google Maps. Links are shown as **Open** / **Opened** only.

### Import (Google Maps → Afiyeat)

The import reuses the CP12 sheet and its import engine: the same review, duplicate checks, statuses, progress,
Stop, exact results and retry by row id. CP27 adds the following.

- **Source.** A toggle for Apple Notes | Google Maps. The Google side has Takeout steps (Deselect all, tick only
  **Saved**, export a .zip), a link to takeout.google.com, the iPhone file picker (`.zip`, `.csv`) and pasted links.
- **Choose lists.** Every Saved list in the archive is shown with its place count, plus how many saved entries
  aren't places (Shopping or web pages; these are never imported). Select all / Deselect all.
- **Review.**
  - Search by name or note, filter by source list, and Select all / Deselect all (these act on what's shown).
    Single places can be unticked.
  - Only place list types are offered: Restaurants, Coffee Shops, Bars & Nightlife, Things to Do, Travel,
    Stores and any other preset with a location. Wines, Coffee Beans, Books, Movies and similar are not offered.
  - The destination is a new private preset list, or an existing compatible list (the same CP12 rules), so no
    unrestricted custom list.
- **Status.** Every place imports with the list's wish status (Want to Go, or `to_go` on My Restaurants). Only
  ticking **"I've been to the selected places"** and choosing the done status changes that. No visit date is ever
  invented.
- **Notes.** Off by default. With **Bring my notes along**, the person's Google note goes into Notes. This is
  disabled, with an explanation, for lists that don't show notes.
- **Links.**
  - **Keep each place's Google Maps link** is on by default for personal lists. The link is stored in a
    "Google Maps" detail (`c_google_maps`, text) in the list's existing owner-only details (`lists_v2_owner_fields`,
    already in production). There is no new table or column.
  - The field is added with an update guarded by `updated_at` (or an insert-only row when the list has no
    details). The value goes in only when the item's field is empty, with the same guarded write and take-back
    as CP26 `applyGeo`.
  - My Restaurants has no free detail (`restaurant_owner_values` allows only `c_cuisine`), so links aren't kept
    there. The sheet says so.
- **Manual correction.**
  - Names are editable.
  - A same-name place gets an address field.
  - **Find on Apple Maps** searches Apple for that one row (only the words in the field are sent, as in every
    Afiyeat place search). The person picks the place, and only its Apple Place ID is stored, by the normal save
    rules.
  - Nothing is ever matched automatically, and an unidentified place is imported as typed, never replaced by
    another establishment.
- **Geography.** CP26 suggestions appear per row as in CP12 (ticked suggestions only, written with the guarded
  `applyGeo`).

### Duplicates (CP12 detection extended)

| Case | Behaviour |
|---|---|
| Already in the destination | Same Google link, or (with no link on either side) the same name and address: shown "Already in this list · skipped", unticked. |
| Same place in several Google lists | The repeat is "Repeated above · skipped". |
| Repeated import | Recognised by the kept link, even if the item was renamed. Skipped, and nothing on the existing item (notes, details, geography, status) is touched. |
| Partial failure / retry | Rows keep their ids. A retry finds rows that landed and runs only the rest. A link is written only into an empty field, so never twice. |
| Same name, different place | Different Google links: both kept, flagged "Same name as another place". The existing save-time rule treats same name + no address as a duplicate, so the person adds an address or an Apple match to keep both. |
| Ambiguous / missing IDs | No Place ID is derived from names or undocumented URL shapes. The place imports by name, or by an Apple match the person chose. |

### Export (Afiyeat → Google Maps)

This reuses the CP24 selection: scope, Select All / Deselect All and single items.

- **Where.** "Open in Google Maps" is in the selection bar for lists of places only (`show_location`). "Export to
  Google Maps" is in the list menu of personal and shared place lists. My Restaurants uses Select.
- **Places with a genuine Google Place ID.** These come only from a kept link with `query_place_id`,
  `destination_place_id`, `origin_place_id` or a single-ID shortlist. They go into **numbered shortlists**, each
  with ≤ 20 IDs and ≤ 2,048 characters, in order. Repeats are included once and counted.
- **Places with their own Google Maps link but no documented ID.** This is typical of Takeout (`/maps/place/…`
  links). They open by that link, one at a time.
- **Everything else** gets a documented search link for "name, address the person typed" and is counted under
  **to check**. None is left out. A place picked from Apple Maps is searched by name only: Apple's place details
  are never passed to Google.
- **Opening.** Links are real `<a target="_blank">` links, so `google.com/maps` opens the Google Maps app as a
  universal link, or Safari if the app isn't installed (the same hand-off as the existing directions links).
- **Counts.** "N Google places · N Google links · N to check", and "N opened". Nothing says "saved".

## Verified Google capabilities (18 Dec 2026)

| Source | What it says (paraphrased) | Use in CP27 |
|---|---|---|
| [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) | Cross-platform URLs. Shortlist: `map_action=shortlist`, `place_ids` required, comma-separated, **max 20**; the user can save, share or explore them. Search: `query` (+ optional `query_place_id`). URLs ≤ 2,048 characters. No API key or billing needed. Opens the Google Maps app when installed, otherwise the browser. | Export links, and reading names and IDs from pasted links. |
| [Create a list of places — Export your saved lists](https://support.google.com/maps/answer/7280933) | Export saved lists at takeout.google.com with **Saved** checked. | Import instructions and link. |
| [Data Portability — Saved schema](https://developers.google.com/data-portability/schema-reference/save) | Saved collections as CSV: a description line, then `title`, `note`, URL, `tags`, `comment`. Sample URLs include Maps `/place/…` links, Shopping and Search links. **No Place ID, coordinates or address columns.** | Parser, and the "not a place" count. |
| Data Portability scopes (`dataportability.saved.collections`: Sensitive; `dataportability.maps.starred_places`: Restricted) | Export ("move a copy") only. **No write or sync access.** | Not used (would need OAuth app verification). |
| [Places API policies](https://developers.google.com/maps/documentation/places/web-service/policies) | Place IDs are exempt from caching limits and may be stored indefinitely. Lat/lng may be cached for ≤ 30 days. Other content may not be stored. Attribution rules apply. | Only the person's own link (which may contain an ID) is stored. No Places content. |
| [Place IDs](https://developers.google.com/maps/documentation/places/web-service/place-id) | Variable length, no maximum. Can become obsolete; refresh is recommended after 12 months (an ID-only Place Details call). | The ID check accepts 16–512 characters; Apple IDs (`I` + 16 hex) are rejected. |
| [Pricing](https://developers.google.com/maps/billing-and-pricing/pricing) | Text Search Essentials (IDs Only) and Place Details Essentials (IDs Only) have unlimited free usage. The Resolution API (ResolveNames / ResolveMapsUrls) is billed as Text Search Essentials (IDs Only). | Only in the proposal below. |

### Unsupported and limits

- **No direct read or write of Google Maps lists.** There is no public API. Data Portability is export-only and needs
  OAuth verification. Afiyeat doesn't scrape and doesn't call undocumented endpoints.
- **Takeout links usually have no Place ID.** `/maps/place/…/data=!…` encodes an internal feature id, not a Place
  ID, so Afiyeat doesn't parse it. Such places export as their own link (one at a time) or as a search, not in a
  shortlist. Shortlists apply to places whose link carries a documented Place ID (for example links built with Maps
  URLs, or a future server-side resolution).
- **Short share links** (`maps.app.goo.gl`) can't be read without asking Google. They are reported as unreadable,
  never guessed.
- **Starred places / Labeled places** are not part of the documented Saved CSV schema, so they are not read.
  Third-party guides report that Takeout omits lists the person joined but didn't create (to verify on a real
  account).
- **Limits.** Archive ≤ 100 MB; each list CSV ≤ 5 MB (larger lists are skipped, never decompressed); ≤ 100 lists;
  ≤ 5,000 places per import (the rest is counted); names ≤ 200 and notes ≤ 2,000 characters.
- **Saving in Google Maps** is always the person's own action in Google Maps.

## Privacy and security

- **The archive stays on the phone.** It is read with `fflate`'s `unzipSync`. Only `.csv` entries within the size
  limit (and with no `..` path) are decompressed, and only CSVs with the Saved header are used. Mail, contacts and
  every other product's data are never decompressed. Tests check that nothing from them reaches the result.
- **Nothing is sent or logged.** No list contents and no Google account information are transmitted or logged.
  Only rows the person imports are written, to their own private lists. Nothing is published or shared.
- **Links are checked before use.** Only `https` links on Google Maps hosts are kept or opened; `http` is upgraded,
  and other hosts are refused.
- **Nothing new is connected.** No scraping, undocumented API, credential capture, OAuth, new permission, provider
  call or automatic sharing.

## Needs owner approval (proposals only, not implemented)

1. **Server-side Place ID resolution**, so more exports become shortlists.
   - What: an Edge Function proxy calling Places API **Text Search Essentials (IDs Only)** with
     `name + address`, or **ResolveMapsUrls** with the kept link.
   - Needs: a Google Cloud project, a billing account, a server-side API key (a Supabase secret, never in the app)
     and Maps Platform terms acceptance.
   - Cost: the IDs-Only SKUs are listed with unlimited free usage. Resolution is billed under that SKU. Confirm
     quotas before enabling.
   - Privacy: place names and addresses (not the archive) would go to Google. This needs a privacy-policy update.
   - Licensing: Place IDs may be stored indefinitely; refresh after 12 months.
   - Matches must still be confirmed by the person (never auto-replace).
2. **Data Portability API** (an OAuth import without Takeout). This needs the Sensitive scope
   `dataportability.saved.collections` (plus the Restricted starred-places scope if wanted), Google OAuth app
   verification, a backend token exchange, and a privacy review. It is still export-only and gives no write-back.
   Not recommended now.
3. **Optional dedicated columns** (for example `google_place_id` on items) instead of the owner detail. This
   would need a migration, and none is proposed in CP27.

## Screenshots (demo build, synthetic data, 390 pt)

Generated by `npm run build:demo && node scripts/preview/cp27.mjs docs/release/cp27`. The script asserts that no
request left localhost, that 7 places were imported with 7 kept links, no notes and the wish status, and that
every export link is a Google Maps URL.

| | |
|---|---|
| ![](01-import-google-input.png) Import: Google Maps source, Takeout steps | ![](02-import-choose-lists.png) Choose lists |
| ![](03-import-review-top.png) Review: place types, destination, "been there" off | ![](04-import-review-options.png) Notes off, links kept, filter, Select all |
| ![](05-import-review-search.png) Search; the same place from another list skipped | ![](06-import-result.png) Result |
| ![](07-list-menu-export.png) List menu: Export to Google Maps | ![](08-export-selection.png) Whole list selected for review |
| ![](09-export-dialog.png) Shortlist + own Google link | ![](11-export-my-restaurants-to-check.png) My Restaurants: every place a search to check |

## Test evidence

| Suite | Tests |
|---|---|
| `tests/cp27GoogleLinks.test.ts`: Place ID rules (Apple IDs rejected), documented params only, search links with special and international characters, shortlists of **1, 20, 21, 100** IDs and long IDs within 2,048 characters, export plan (IDs / links / unresolved / repeats, nothing dropped) | 17 |
| `tests/cp27Takeout.test.ts`: single and multiple lists, description line, non-place entries, BOM/CRLF, malformed CSV, size limits, unrelated archive data never read, path traversal, 5,000-place cap, pasted links and short links | 12 |
| `tests/cp27ImportPlan.test.ts`: link-aware duplicates (across lists, destination, repeats, same-name branches), wish status and no visit date, notes only when chosen, Apple match stores only the Place ID, links once each, partial failure and retry, repeat import, new list | 13 |
| `tests/cp27OwnerLink.test.ts`: the "Google Maps" detail added without losing or reordering fields, hidden stays hidden, guarded against concurrent changes, 30-field cap, the link goes only into an empty field, taken back if the field is hidden mid-write | 9 |
| `tests/cp27ImportSheet.test.tsx`: the sheet end to end (file picker, unsupported and corrupt files, lists step, place-only types, search, filter, select/deselect, notes and "been there" opt-ins, pasted links) | 6 |
| `tests/cp27ExportDialog.test.tsx`: counts, numbered batches, own link, searches to check, Apple details never sent, Opened ≠ Saved, place lists only | 5 |
| `tests/cp27Selection.test.tsx`: list menu "select all for review" | 2 |

Cumulative: **123 files, 1,874 passed, 5 skipped**. Typecheck 0 errors; lint 0 errors (the same 27 earlier
warnings); `build` and `build:demo` OK. There are no changes to `supabase/`, `db/proposals`, `config.toml` or
functions. The pinned Path A package is untouched.

Achievements: imported places count toward **Collector** (saved items), as any saved or Apple Notes import does.
Visit-based badges (Explorer, Foodie, Café Hopper, Globetrotter…) only move if the person chose "I've been to the
selected places".

## Needs real Google Maps verification (iPhone)

The full checklist is in [IPHONE_ACCEPTANCE.md](../consolidated/IPHONE_ACCEPTANCE.md#google-maps-import-and-export--cp27).
In short:

1. A real Takeout "Saved" export: the column headers and URL shapes as documented, notes, and default lists (Want to
   go, Favorites, Travel plans).
2. The iPhone Files picker returns the .zip, and it is read fast enough at realistic sizes.
3. A shortlist link opens the Google Maps app (and Safari without it) and lets the person save the places.
4. `/maps/place/…` links from Takeout open the right place in the app.
5. Search links land on the right place for typical names and addresses.
