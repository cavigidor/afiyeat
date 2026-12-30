# CP26 · My Passport: geographic intelligence, regional maps and usability

Branch `feat/cp26-passport-geography`, based on CP25 head `6cd3be0e9bd0ea3874b36fe2a6e47271fd0ae785` (draft PR #36).

**Scope of the branch**
- App code, bundled map data and tests.
- Two proposals for review, neither applied nor deployed anywhere:
  - a backfill SQL schema;
  - an Edge Function.

**Left unchanged**
- No production change, migration, backfill, function deployment or AI call.
- No change to `supabase/config.toml` or secrets.
- PRs #29–36 and the pinned Path A migration candidate.

Companion documents:
- [GEO_DATA.md](GEO_DATA.md): boundary sources, licences, checksums, multi-country groupings and approximations.
- [BACKFILL.md](BACKFILL.md): the owner-only dry run from a protected backup, approval, apply and revert, and the AI cost estimate.

## CP26.1 corrections (PM conditional acceptance of `84ca8c6`)

| # | Correction | Where |
|---|---|---|
| 1 | Integrate the requested CP25 corrections | Done in the next round (below): the list arrived with the PM's final corrections. |
| 2 | Browse the whole catalog without typing, efficiently | The picker opens on Suggested, Popular, the field's wine or coffee regions, multi-country regions and every country A–Z with how many places it holds. A chevron opens a country: the whole country, its regions, wine and coffee regions and every subdivision A–Z. Territories' subdivisions are listed at the end. Every one of the 4,797 places is reachable without typing (tested). A windowed list mounts only the rows near the screen (fewer than 40 of 250+ at the top level, tested). `lib/geo/browse.ts`, `components/geo/WindowedList.tsx` |
| 3 | Mark approximated boundaries on the globe itself | Approximate areas (Bordeaux as Gironde, Burgundy, Champagne, Alsace, Rioja, Sumatra, Java, Sulawesi, Yirgacheffe as its woreda) are drawn **hatched** in the shader. A chip on the globe reads "Hatched: approximate area · Bordeaux, …". The list rows, the caption and the details sheet say it too. A subdivision that is also completed exactly (Gironde itself) is drawn solid. Places without a boundary stay unshaded, and the text now says their country is not shaded in their place. |
| 4 | Passport and My World classify alike | One reader per field (`achievements/normalize.ts`) now understands every label the selector saves: "Tuscany, Italy" is Italian cuisine, and "Cauca (Department), Colombia" is Colombia. A multi-country region ("Middle East") counts as **regional**, never as a country and no longer as "unclear". My World counts countries with exactly that reader on exactly the same records, so Countries visited, Around the World and Bean Explorer match My World. A test checks all 4,797 catalog labels give the same country both ways for each field, and that multi-country regions never raise Countries visited. Territories (American Samoa, Northern Cyprus…) are not countries. The meanings stay separate: Travel is where you went, Cuisines where the food is from, Coffee where it grew, Wines where it was made. |
| 5 | Better AI suggestions, abstaining when unsure (still off) | The model must cite the item's own words and list any alternative it considered. The app accepts an answer only if: the model is confident and lists no alternative; the evidence is really in what was sent and is more than a grape, product or venue word; the place is exactly in the catalog (no fuzzy matching); and the kind fits the field (a multi-country region only for a cuisine). It is still only a suggestion, never written over a value. `lib/geo/aiValidate.ts`; 21 tests. `VITE_GEO_AI` is unset and the function is not deployed. |
| 6 | Backfill hardened | Each write is a conditional, atomic upsert, so a value the person saves concurrently always wins. Items are skipped as **stale** if renamed since they were classified (name fingerprint) or if their details were saved after the snapshot (even to clear the field). Each write records the row version it produced; revert removes a value only if the row is untouched since, so a later choice, even of the same value, stays. Plans from another classifier version or older than 7 days are refused. Tested on PGlite (23) and in **real two-connection races on Postgres 16** (4). |
| 7 | Owner-only dry run from the protected backup | `scripts/geo/owner-dry-run-from-backup.sh` restores the backup into a throwaway local Postgres. It exports **only the owner's** eligible items in a read-only session (owner id read from a file in the protected folder), runs the rules-only dry run (no AI, no network) and deletes the throwaway copy. Results are 0600 files in the protected folder; only counts are printed. Rehearsed end to end on a synthetic backup. |

## Final CP25/CP26 corrections (PM review of `3ec51f9`)

| # | Correction | Done |
|---|---|---|
| 1 | CP25: identify a tapped Apple place with `PlaceLookup.getPlace(annotation)` | The annotation's own `id` is never used. Every tap is looked up, including annotations without an ID. The Place ID Apple returns is the authoritative one; if it's already a result or saved marker, that pin's preview opens instead. Add to list is disabled until Apple answers. A failed lookup shows Try again. Rapid taps, deselection, closing, a chip change and leaving Explore all drop stale answers. Apple data stays in memory only. See [CP25 README](../cp25/README.md). |
| 2 | CP25: location lifecycle | The location watch runs only while the Explore map itself is on screen and the app is in the foreground (Capacitor `appStateChange` / page visibility). Permission is re-checked on resume without a prompt. On a deny, a revoke or an account change, every position is cleared. Only one watcher runs at a time, and stale callbacks are ignored. Recenter is the only prompt. |
| 3 | CP26: an unidentified subregion never becomes its country | `qualifiedPlace` returns *unresolved* for "Something, Country" when the something isn't recognised or is ambiguous ("Hidden village, Italy", "Paktiya, Afghanistan"). Nothing is shaded and no suggestion is made, and the field shows "Not a place Afiyeat can map - choose one to see it on My World", with Change. Explicit countries ("Italy") and valid regions ("Tuscany, Italy", "Road trip in Tuscany, Italy") are unchanged. My Passport still counts the country the person typed after the comma (Countries visited is about countries); only the map shading needs the specific region. |
| 4 | CP26: Quick Save and import can't overwrite | `applyGeo` uses only existing database behaviour. With no details row yet it does a plain insert, so a concurrent save makes it fail on the key. Otherwise it does an update guarded by the row's `updated_at`, which the existing triggers bump on every save, so any concurrent change to this field or another makes it match nothing. If the field is hidden or redefined during the write, the value is taken back, but only if the row is untouched since. When a safe write can't be guaranteed, the suggestion is skipped and the person's data is kept. |
| 5 | Backfill and AI decisions | The owner-only dry run is unchanged in scope. `review.md` is now a checklist, and only lines the owner ticks survive `scripts/geo/backfill-confirm.ts`. `backfill-apply-sql.ts` refuses anything not confirmed or not rules-only, so only correctly confirmed classifications can ever reach Passport achievements. Reports say "rules-only classification - no AI enrichment"; the AI estimate is labelled hypothetical and not performed. If the real Lovable archive won't restore into plain Postgres, use the verified isolated Supabase restoration and point the same owner-only dry run at it (see BACKFILL.md). `classify-geography` stays disabled and undeployed. Nothing is applied, and no private data is sent to any AI provider. |

Not changed: tomorrow's approved migration artifacts (the Path A package and `supabase/migrations`), `supabase/config.toml`, PRs #29–36. Nothing was deployed, applied, backfilled or sent to an AI provider.

## What changed

### 1. One geographic selector everywhere
`GeoSelect` (`src/components/geo/GeoSelect.tsx`) replaces the free-text geographic field in every place that edits one:

| Preset | Field (existing) | Means |
|---|---|---|
| Restaurants (My Restaurants and Restaurants lists) | Cuisine `c_cuisine` | where the food is from, never where the restaurant is |
| Coffee Beans | Origin `c_origin` | where the beans grew, never where they were roasted |
| Wines | Region `c_region` | where the wine was made |
| Travel | Country `c_country` | the country, state, province or region visited |

- **Where it appears:**
  - add and edit forms (My Restaurants' `CuisineField`, and list item Details through `DetailsFields`);
  - Quick Save from Explore;
  - the Apple Notes import;
  - shared lists, where the item editor shows the owner's details.
- **The picker:**
  - one search box covering countries, states and provinces (4,596 subdivisions), wine and coffee regions, and 24 multi-country regions;
  - results are scrollable;
  - each result says what it is, e.g. "Department · Colombia" or "Multi-country region · 17 countries".
- **Changing or clearing:**
  - "Change" and "Clear" are always available;
  - leaving the field empty is fine;
  - "Use "…" as written" keeps text that matches nothing (it won't show on My World).
- **What is stored:**
  - the existing text field, as a canonical label: `Italy`, `Tuscany, Italy`, `Middle East`;
  - no new field, table or API;
  - older free text is still read: "Italian" counts as Italy, and "Ethiopia Guji" as Ethiopia.

### 2. Three levels
Every place is one of three kinds:
- **Country.**
- **Subnational:** a state, province or region, or a curated wine or coffee area.
- **Multi-country region:** documented groupings such as the Middle East (17 states), Levant, Maghreb, Balkans, Scandinavia, Southeast Asia and Caribbean.

Every grouping has a stated basis (UN M49, a union's members, and so on) and member list in [GEO_DATA.md](GEO_DATA.md). Groupings are only offered where a person would name one, such as a "Middle Eastern" restaurant. They are never inferred from a country.

### 3. Suggestions (autofill) that never invent
`src/lib/geo/classify.ts` is the single classifier. Autofill, the import and the backfill dry run all call it, so one item always gets the same answer.

**How a suggestion is shown**
- It is labelled **"Suggested: … · From the coffee's name · not saved until you use it"**, with **Use** and **Dismiss**.
- Nothing is written until the person taps Use.
- No suggestion is ever made over a value that is already set.

**Examples from the brief, each covered by tests (`tests/cp26GeoClassify.test.ts`)**

| Input | Suggestion |
|---|---|
| Sassicaia (wine) | Tuscany, Italy |
| Château Margaux (wine) | Bordeaux, France |
| Ethiopia Yirgacheffe (coffee) | Yirgacheffe, Ethiopia |
| Colombian coffee | Colombia |
| Anatolia Turkish Grill (restaurant) | Türkiye |
| Middle Eastern restaurant | Middle East |
| Amalfi Coast (travel) | Campania, Italy |
| Pinot Noir (wine) | none |

**Rules**
- **Evidence:** a place is suggested only when the item names it, or names a curated estate or appellation. There is no inference from a product type such as a grape, roast, "espresso" or "red wine".
- **Restaurants:** only a cuisine named in the restaurant's name counts. The address, Apple category and map location are never used.
- **Coffee:**
  - only the coffee's own name counts, never the roaster;
  - "Swiss Water", "French roast", "Italian roast", "Vienna", "Turkish coffee" and the like are processes or styles, not origins.
- **Ambiguity:** two different places named in one item, as in "Kenya Ethiopia", give no suggestion. Blends and "house" or "various" items are left alone.
- **Never overwrite:** an existing value is never overwritten. That covers a manual choice and legacy text too.
- **Order of sources:** existing metadata first (the item's own details, such as a wine's producer and vineyard). The AI fallback below comes only after that, and is off by default.

### 4. AI fallback (proposal, off)
`src/lib/geo/aiSuggest.ts` shows "Suggest a place from the name" only when `VITE_GEO_AI=1`. It is off in every build, and the function is not deployed.

**What is sent**
- The preset and the item's name.
- For wines, also the producer, label name and vineyard.
- Never notes, ratings, photos, account identifiers, locations, Apple Maps data or the roaster.

**What happens to the answer**
- It is accepted only if it names a place in the app's own catalog.
- It is shown as a suggestion like any other.

### 5. Regional highlighting on the globe
The globe now shades subdivisions and curated areas themselves, not their whole country.
- **What is shaded:**
  - Tuscany shades Tuscany only;
  - Bordeaux shades the Gironde department, with a note that this is an approximation;
  - California shades California only;
  - Yirgacheffe shades the Yirgachefe woreda;
  - Middle East shades its 17 member states;
  - Italy and Ethiopia shade the whole country.
- **Boundary data:**
  - Natural Earth admin-1 (public domain);
  - one geoBoundaries woreda (ODbL), for Yirgacheffe.
  - Both are baked into one ID texture. It is loaded lazily, and only when a region is shown.
- **No boundary:** where no licensed boundary exists (Napa Valley, Douro, Sidama, Kona and others), the place is never shown as its country. It appears in the list with "No map boundary for this region", and its details sheet says so.
- **Tiny areas:** areas too small to see (Bahrain, Yirgachefe) get a marker.
- **Overlaps:**
  - A country and one of its regions are tinted once, at the stronger tint, never doubled.
  - Counts are distinct places. Travel's headline counts countries, so a region counts its country once and a multi-country region adds none.
  - Nothing is counted twice.
- **The globe's look:** palette, lighting, borders, ocean and motion are unchanged.

### 6. Separate maps per preset and per list
On My Passport, My World has four tabs: **Travel, Cuisines, Coffee, Wines**.
- A list picker shows any single list, including My Restaurants.
- Each map uses only that preset's field.
- Badges, alcohol exclusions and Passport totals are unchanged. Achievements code is not touched.

### 7. Details on tap
Tapping a highlighted place, or choosing it from the list, opens a sheet showing:
- the place name and kind;
- the tab or list;
- the count of completed items, and the items that contribute;
- the basis and note of a grouping or approximation.

Each item opens its list. Saved-only (wishlist) items are listed separately under "Saved for later" and are never highlighted ("Saved isn't completed, so this isn't highlighted yet"). Edits show automatically: My World reads the same achievements data, which the existing watcher refreshes after any list, item, detail or cuisine change.

### 8. Globe usability
- **Gestures:**
  - the inline globe takes one-finger rotation and pinch zoom (`touch-action: none`), with + and − buttons always shown;
  - taps select the most specific place under the finger (`placeAt`: completed first, then the smallest area).
- **Page scrolling:** the inline globe is about 78% wide and centred, so there is always page beside it to scroll by. The caption says so.
- **Fullscreen:** "Expand globe" is kept.
- **Kept as before:**
  - "All places" (search and list), keyboard and screen-reader labels, and reduced motion;
  - pausing when hidden, context-loss recovery and texture disposal.

### 9. Data integrity
- The existing owner-only fields and RLS are used, so there is no new table.
- One classifier produces suggestions; one renderer and one `computeGeoWorld` produce the maps.
- Cuisine, origin, wine region and travel destination stay separate fields and separate maps.
- A restaurant's location never becomes its cuisine.
- Values are per account (owner RLS, unchanged).
- Imports and Quick Save write only into an empty, defined, visible field.

## Backend proposals (for review; nothing applied or deployed)

**1. `db/proposals/cp26_geo_backfill.sql` and `cp26_geo_backfill_rollback.sql`**
- Independent of the Path A package, and not in the release sequence.
- Adds a private schema `afiyeat_geo` holding a run log and `apply_change` / `revert_run`.
- **What it may write:**
  - only fills empty, defined, visible fields, re-checked atomically at the moment of writing;
  - skips items renamed since the dry run, or saved after the snapshot (`stale`);
  - processes each item's field once, ever;
  - reverts only rows untouched since the backfill (row version), so anything the person saved afterwards stays.
- **Access:** no grants to `anon` or `authenticated`.
- **Tests:**
  - PGlite over every repository migration plus the release sequence (23 tests).
  - Real two-connection races on Postgres 16: `supabase/tests/geo-backfill/run.sh` (4 races, plus the owner workflow end to end).
- **Tooling** (none of it writes to a database):
  - `scripts/geo/owner-dry-run-from-backup.sh` and `owner-dry-run.ts`: the owner-only dry run.
  - `scripts/geo/export-owner-eligible.sql`: read-only, owner-only export.
  - `scripts/geo/backfill-dry-run.ts`: counts-only report.
  - `scripts/geo/backfill-apply-sql.ts`: turns approved proposals into one reviewable SQL file and refuses stale plans.
- Only needed if the owner wants existing items backfilled. See [BACKFILL.md](BACKFILL.md).

**2. `supabase/functions/classify-geography/index.ts`**
- The AI fallback; optional. CP26.1: the model must cite the item's words and list alternatives; the function passes an answer on only when it is confident, cited and unique. The app re-checks everything (`lib/geo/aiValidate.ts`).
- Uses the existing `LOVABLE_API_KEY` and the existing `ai_scan_try_consume` daily allowance (20 per user, shared with recipe scans).
- Deploying it later would need:
  - a per-function Lovable request;
  - a `[functions.classify-geography] verify_jwt = true` block in `supabase/config.toml`;
  - a build with `VITE_GEO_AI=1`.
- The app works fully without it.

## Evidence

**Tests**
- `npm test`: 116 files, 1810 tests passed, 5 skipped (the real-Postgres cases, run separately below). CP26.1 added 49 tests, and the final CP25/CP26 corrections 28 more:
  - `tests/cp26ApplyGeo.test.ts`: concurrent saves, other fields edited, a field hidden while writing.
  - `tests/cp26BackfillConfirm.test.ts`.
  - Unresolved subregions in `tests/cp26GeoClassify.test.ts` and `tests/cp26GeoWorld.test.ts`.
  - PlaceLookup, stale taps and location lifecycle in `tests/exploreMapFirst.test.tsx`, `tests/cp25Location.test.tsx` and `tests/cp25PlaceMap.test.tsx`.
- Real Postgres 16 (`PG_BIN=/usr/lib/postgresql/16/bin supabase/tests/geo-backfill/run.sh`): 4 of 4 races and 5 of 5 owner dry-run checks pass, and the backup workflow passes end to end (owner only).
- `npm run typecheck`, lint (0 errors; no warnings in changed files), `npm run build` and `npm run build:demo` pass.
- `npm run globe:check`: 59 of 59 checks passed.
- CP26 test files:
  - `tests/cp26GeoClassify.test.ts`: catalog, search, the brief's examples, and the never-invent and never-overwrite rules.
  - `tests/cp26GeoBrowse.test.tsx` (CP26.1): every place reachable without typing; windowed rendering; drilling into a country.
  - `tests/cp26GeoWorld.test.ts`: per-preset and per-list maps, regional shading, groups, no-boundary places, counts without duplication, completed vs saved-only, tap resolution, and Passport, badges and My World agreeing.
  - `tests/cp26GeoConsistency.test.ts` (CP26.1): all catalog labels give the same country in Passport and My World, for each field; multi-country regions never inflate Countries visited.
  - `tests/cp26GeoAi.test.ts` (CP26.1): AI answers accepted or refused, privacy of the payload, and the switch being off.
  - `tests/cp26BackfillDryRun.test.ts`: report counts, no names in the report, and AI estimate.
  - `tests/cp26GeoBackfill.db.test.ts`: the SQL proposal (stale, races simulated, revert with later choices), the owner-only export and the generated apply file.
  - `tests/cp26GeoBackfill.pg.test.ts` and `tests/cp26OwnerDryRun.test.ts` (CP26.1): real races, and the owner dry run's guards and end-to-end run.
- Updated tests: `tests/restaurantCuisine.test.tsx` (the cuisine picker) and `tests/globeCanvas.test.tsx`.

**Demo screenshots** (`npm run build:demo`, synthetic data, 390 px)

| | |
|---|---|
| [Wines: Tuscany solid; Bordeaux, Rioja, Burgundy hatched as approximate](1-wines-tuscany-bordeaux-rioja.png) | [Cuisines: Middle East and Tuscany](2-cuisines-middle-east-tuscany.png) |
| [Travel: California only](3-travel-california-only.png) | [Coffee: Yirgacheffe only](4-coffee-yirgacheffe.png) |
| [All places list](5-places-list.png) | [Tuscany details on tap](6-tuscany-details.png) |
| [Napa Valley: no map boundary](7-napa-no-boundary.png) | [One list's own map](8-wines-one-list.png) |
| [Origin suggestion from the coffee's name](9-coffee-origin-suggestion.png) | [Picker: subdivision search](10-geo-picker-search.png) |
| [Picker: multi-country region](11-geo-picker-region.png) | [Picker: browsing countries A–Z without typing](12-geo-browse-scroll.png) |
| [Picker: one country opened (Colombia)](13-geo-browse-country.png) | |

**Synthetic dry run:** [dry-run-synthetic/report.md](dry-run-synthetic/report.md), covering 42 eligible items:

| Result | Items |
|---|---|
| Already set | 5 |
| High-confidence proposals | 24 |
| Ambiguous | 2 |
| Unresolved | 11 |

## Known limitations
- **Boundaries:**
  - **Approximations:** Bordeaux, Burgundy, Champagne, Alsace and Rioja are shown as their departments or province, Sumatra, Java and Sulawesi as their provinces, and Yirgacheffe as its woreda. They are drawn hatched on the globe, with a chip on the globe, and each says so in its details.
  - **No boundary:** many wine and coffee regions, and Napa or Sonoma as counties, have no licensed boundary in the bundled data. They are listed but not shaded.
  - Natural Earth names and borders are its own, at 1:10m.
- **Travel autofill is deliberately conservative:**
  - it suggests from a destination that is a place name, a curated area ("Amalfi Coast") or "Region, Country";
  - it does not guess from city names or from a subdivision buried in longer text.
- **Memory:** showing a region loads one more 4096×2048 ID texture, about 16 MB on the GPU and 16 MB of CPU pick data. This happens only while regions are shown; country-only views are unchanged.
- **Typed text:** "Use as written" stores unmapped text. It is kept, but won't appear on My World.
- **AI fallback:** proposal only; not deployed and off. Its stricter checks are tested against recorded answers, not a live model.
- **Owner dry run:** ready, but not run on the real backup. The restore of a Lovable/Supabase dump into plain Postgres is rehearsed only with a synthetic `pg_dump`. The script stops if the tables it needs aren't restored.
- **CP25 corrections:** not integrated; the list wasn't found (see the table above).
- **Passport wording:** "N cuisines/origins are from a multi-country region" now replaces "couldn't be matched" for those values. Badge counts are unchanged for values that were already countries. A saved "Tuscany, Italy" or "Huila, Colombia" now counts its country, as My World always showed it.
- **Real touch:** gestures were exercised by script in Chromium. Real WebKit touch needs the iPhone check below.

## iPhone acceptance checklist (next approved build)
The cumulative checklist now carries the CP25 and CP26 steps, including the corrections: `docs/release/consolidated/IPHONE_ACCEPTANCE.md` (sections "Explore map • CP25" and "My World by place and geographic fields • CP26"). The list below is the CP26 detail.

1. **Restaurants:**
   - My Restaurants: add "Anatolia Turkish Grill" and see "Suggested: Türkiye". Tap Use, then Change, then Clear.
   - A restaurant whose name names no cuisine ("Chez Luigi", in Paris) suggests nothing; its address is never used.
2. **Coffee Beans:**
   - "Ethiopia Yirgacheffe" suggests Yirgacheffe, Ethiopia.
   - A roaster from Seattle suggests nothing.
   - "Swiss Water Decaf" suggests nothing.
3. **Wines:**
   - "Sassicaia" suggests Tuscany, Italy.
   - "Pinot Noir" suggests nothing.
4. **Travel:**
   - Open Country without typing: scroll to Italy, tap its count, choose Tuscany. Scrolling stays smooth.
   - "Amalfi Coast" suggests Campania, Italy.
   - Search "huil" and see Huila, Colombia.
   - Search "middle" and see Middle East.
5. **Quick Save and import:**
   - Quick Save a Turkish restaurant from Explore, and see the "Cuisine: Türkiye?" toast with Add.
   - Import Apple Notes with suggestions ticked and unticked.
6. **My World:**
   - Each of the four tabs shades only regions where expected: Tuscany, not all of Italy.
   - Bordeaux, Burgundy and Rioja are hatched, with the "Hatched: approximate area" chip on the globe.
   - Countries visited on My Passport equals the Travel tab's count; a "Middle East" trip doesn't add a country.
   - The list picker shows one list.
   - Napa shows "No map boundary".
7. **Gestures:**
   - One finger turns the globe, pinch zooms, and taps pick the right place.
   - The page scrolls when dragging beside the globe.
   - Expand and close fullscreen.
8. **Accessibility and performance:**
   - VoiceOver reads the field ("Origin: Yirgacheffe, Ethiopia. Change").
   - The globe stays smooth after a region tab is opened, and memory settles after leaving My Passport.
