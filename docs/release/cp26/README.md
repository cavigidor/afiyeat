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
- [BACKFILL.md](BACKFILL.md): the dry run, approval, apply and revert procedure, and the AI cost estimate.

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
  - only fills empty, defined, visible fields;
  - processes each item's field once, ever;
  - reverts exactly what it wrote, and keeps anything since changed by the person.
- **Access:** no grants to `anon` or `authenticated`.
- Tested on PGlite over every repository migration plus the release sequence (19 tests): applying, hiding, once-only, reverting, access, rollback, the read-only export query in BACKFILL.md, and the generated apply file.
- `scripts/geo/backfill-dry-run.ts` (report, counts only) and `scripts/geo/backfill-apply-sql.ts` (turns approved proposals into one reviewable SQL file) are the tooling. Neither touches a database.
- Only needed if the owner wants existing items backfilled. See [BACKFILL.md](BACKFILL.md).

**2. `supabase/functions/classify-geography/index.ts`**
- The AI fallback; optional.
- Uses the existing `LOVABLE_API_KEY` and the existing `ai_scan_try_consume` daily allowance (20 per user, shared with recipe scans).
- Deploying it later would need:
  - a per-function Lovable request;
  - a `[functions.classify-geography] verify_jwt = true` block in `supabase/config.toml`;
  - a build with `VITE_GEO_AI=1`.
- The app works fully without it.

## Evidence

**Tests**
- `npm test`: 109 files, 1733 tests passed (+4 files and +41 tests for CP26).
- `npm run typecheck`, lint (0 errors; no warnings in CP26 files), `npm run build` and `npm run build:demo` pass.
- `npm run globe:check`: 59 of 59 checks passed. The width check was updated for the deliberately narrower inline globe.
- CP26 test files:
  - `tests/cp26GeoClassify.test.ts`: catalog, search, the brief's examples, and the never-invent and never-overwrite rules.
  - `tests/cp26GeoWorld.test.ts`: per-preset and per-list maps, regional shading, groups, no-boundary places, counts without duplication, completed vs saved-only, and tap resolution.
  - `tests/cp26BackfillDryRun.test.ts`: report counts, no names in the report, and AI estimate.
  - `tests/cp26GeoBackfill.db.test.ts`: the SQL proposal, the export query and the generated apply file.
- Updated tests: `tests/restaurantCuisine.test.tsx` (the cuisine picker) and `tests/globeCanvas.test.tsx`.

**Demo screenshots** (`npm run build:demo`, synthetic data, 390 px)

| | |
|---|---|
| [Wines: Tuscany, Bordeaux, Rioja, Burgundy](1-wines-tuscany-bordeaux-rioja.png) | [Cuisines: Middle East and Tuscany](2-cuisines-middle-east-tuscany.png) |
| [Travel: California only](3-travel-california-only.png) | [Coffee: Yirgacheffe only](4-coffee-yirgacheffe.png) |
| [All places list](5-places-list.png) | [Tuscany details on tap](6-tuscany-details.png) |
| [Napa Valley: no map boundary](7-napa-no-boundary.png) | [One list's own map](8-wines-one-list.png) |
| [Origin suggestion from the coffee's name](9-coffee-origin-suggestion.png) | [Picker: subdivision search](10-geo-picker-search.png) |
| [Picker: multi-country region](11-geo-picker-region.png) | |

**Synthetic dry run:** [dry-run-synthetic/report.md](dry-run-synthetic/report.md), covering 42 eligible items:

| Result | Items |
|---|---|
| Already set | 5 |
| High-confidence proposals | 24 |
| Ambiguous | 2 |
| Unresolved | 11 |

## Known limitations
- **Boundaries:**
  - **Approximations:** Bordeaux, Burgundy, Champagne, Alsace and Rioja are shown as their departments or province, and Sumatra, Java and Sulawesi as their provinces. Each says so in its details.
  - **No boundary:** many wine and coffee regions, and Napa or Sonoma as counties, have no licensed boundary in the bundled data. They are listed but not shaded.
  - Natural Earth names and borders are its own, at 1:10m.
- **Travel autofill is deliberately conservative:**
  - it suggests from a destination that is a place name, a curated area ("Amalfi Coast") or "Region, Country";
  - it does not guess from city names or from a subdivision buried in longer text.
- **Memory:** showing a region loads one more 4096×2048 ID texture, about 16 MB on the GPU and 16 MB of CPU pick data. This happens only while regions are shown; country-only views are unchanged.
- **Typed text:** "Use as written" stores unmapped text. It is kept, but won't appear on My World.
- **AI fallback:** proposal only; not deployed and off.
- **Production dry run:** not run. It needs approval to export item names to the protected local folder (see BACKFILL.md).
- **Real touch:** gestures were exercised by script in Chromium. Real WebKit touch needs the iPhone check below.

## iPhone acceptance checklist (next approved build)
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
   - "Amalfi Coast" suggests Campania, Italy.
   - Search "huil" and see Huila, Colombia.
   - Search "middle" and see Middle East.
5. **Quick Save and import:**
   - Quick Save a Turkish restaurant from Explore, and see the "Cuisine: Türkiye?" toast with Add.
   - Import Apple Notes with suggestions ticked and unticked.
6. **My World:**
   - Each of the four tabs shades only regions where expected: Tuscany, not all of Italy.
   - The list picker shows one list.
   - Napa shows "No map boundary".
7. **Gestures:**
   - One finger turns the globe, pinch zooms, and taps pick the right place.
   - The page scrolls when dragging beside the globe.
   - Expand and close fullscreen.
8. **Accessibility and performance:**
   - VoiceOver reads the field ("Origin: Yirgacheffe, Ethiopia. Change").
   - The globe stays smooth after a region tab is opened, and memory settles after leaving My Passport.
