# CP25 · Explore map usability

Branch `feat/cp25-explore-map`, based on release-blocker head `c3f923893d8f830e587adf1999203e34654a78d2` (PR #30). App code only: no database proposal, Edge Function, secret or configuration change. PRs #29–35 and the production migration candidate are unchanged.

## CP25 corrections (PM, 18 Dec; delivered on `feat/cp26-passport-geography`, PR #37)

**1. Identifying a tapped Apple place**
- `featureFromAnnotation` no longer reads the annotation's own `id`, which isn't Apple's documented Place ID.
- Every tap calls MapKit JS's documented `PlaceLookup.getPlace(MapFeatureAnnotation)` (`resolveMapFeature` in `lib/mapSearch.ts`), including when the annotation has no ID of its own.
- The Place ID in Apple's answer is the authoritative one, and it is the only Apple value that can be saved.
- **While the lookup runs:** the preview shows "Finding this place in Apple Maps…" and a disabled **Finding place…** button. Nothing can be saved yet.
- **When Apple identifies it:**
  - If the Place ID is already a result, an Afiyeat place or a saved marker, that pin's existing preview opens instead; no duplicate preview appears.
  - Otherwise **Add to list** appears, using the existing quick-save flow, list choice and duplicate checks unchanged.
- **If Apple can't identify it** (no answer, no ID, or an error): the preview says so and offers **Try again**. Search by name remains the alternative.
- **Kinds of place lists don't cover:** they are shown but not saved, as before.
- **Stale answers:** `useMapFeatureSelection` numbers every tap. An answer is dropped if it arrives after a newer tap, a deselect of that annotation (MapKit's `deselect` event), closing the preview, changing chip, opening one of our pins, or leaving Explore.
- **Apple data:** details stay in component state only; they are no longer in the query cache either. The `apple-maps` function, `APPLE_PLACE_CACHE_HOURS=0` and the retention plan are unchanged.

**2. Location lifecycle**
- **When it watches:** only while the Explore *map itself* is on screen (map chip, map view rather than the results list, Explore the current tab) and the app is in the foreground.
  - The foreground is judged by Capacitor `appStateChange` in the iPhone app, and by page visibility on the website (`useAppForeground`).
  - Switching to the list, a list chip or another tab, or backgrounding the app, stops the watch.
- **On resume:** permission is re-checked without prompting; a new watch starts only if location is allowed.
- **Permission denied or withdrawn:** the dot, the recenter fix and the cached position are all cleared. This covers the website permission changing, a device permission error, or "not allowed" on resume.
- **Account change:** clears the position and permission state; the cached position is keyed per account.
- **One watcher at a time:** each start is a new generation. A watcher that starts after it is no longer wanted is stopped at once, and old callbacks are ignored. A recenter answer that arrives after an account change or a new search is dropped.
- **Recenter** stays the only place that asks for permission.

## What changed
- **Selectable places.** Explore's own pins keep working as before (saved, Afiyeat and Apple results).
  - Apple's points of interest on the map can now be tapped too (MapKit JS `selectableMapFeatures`: points of interest only). Apple's own place card stays off, and the app's preview opens instead.
  - A tapped place that is already one of Explore's pins opens that pin, so there is one preview per place.
- **Preview.**
  - **Contents:** the name, the category and the address. The address comes from Apple's `PlaceLookup.getPlace(annotation)` (see corrections above) and shows "Loading address…" until it arrives.
  - **What you and others saved:** where you saved the place, and anything Afiyeat members shared about it.
  - **Attribution and actions:** "Place details from Apple Maps", directions, and a full-width **Add to list** (or **Add to another list**) as the main action.
- **Save flow.**
  - **Same flow as before:** the existing quick-save sheet (`QuickSaveSheet` → `listItemSave`), with its preset detection and duplicate checks.
  - **List type:** a tapped place outside the current chip's categories starts from All Places, so its own Apple category picks the list type.
  - **Places not saved from the map:**
    - A feature Apple can't identify (no Place ID from `PlaceLookup`) isn't offered for saving, because only the ID may be stored. "Try again" repeats the lookup.
    - Neither is a kind of place that Afiyeat's place lists don't cover, such as an ATM.
    - The preview says why in both cases.
- **Rotation.**
  - The Explore map turns with two fingers.
  - A compass button (top right) appears only while the map is turned. Tapping it puts north back up.
  - Other maps in the app stay north-up.
- **Your location.** A blue "you are here" dot.
  - It shows only when location is already allowed, and nothing on Explore asks for it except the recenter button, which works as before.
  - After recentering, the dot follows the device. It does this only while Explore is the screen on show and the app is in the foreground, at low accuracy, and stops otherwise.
  - The dot is not a pin: it can't be tapped and isn't counted in results.
- **Kept as before:**
  - chips and their URLs, search, map position, and Search this area (tapping a place never searches or moves the map);
  - the Saved filter, the results list and saved-place pin markers;
  - the "no location" start rules.

## Apple Maps terms and data
Nothing from Apple is stored. Tapped-place details and the lookup live in memory, in component state only (since the corrections, not in the query cache). Saving keeps only the Apple Place ID (`placeColumnsForSave`), and a test checks that the address and coordinates are dropped. The `apple-maps` function, `APPLE_PLACE_CACHE_HOURS=0`, step 8 and the retention plan are unchanged. The followed location only draws the dot: it is not stored or sent anywhere (recentering searches the area around you, as before).

## Evidence
- **Tests:**
  - `npm test`: 105 files and 1692 tests passed (+22 for CP25).
  - `npm run typecheck`, lint (0 errors; existing warnings only) and `npm run build` pass.
  - `tests/exploreMapFirst.test.tsx` (CP25 section): tapped points of interest, the preview, saving, the save rules, the existing-pin case, closing, chip changes, Search this area, the location dot, and recentering with and without permission.
  - `tests/cp25PlaceMap.test.tsx`, against a MapKit stand-in: options per map, the compass, point-of-interest and pin selection, clearing a selection, and the location dot's life cycle.
  - `tests/cp25Location.test.tsx`: watching only when allowed, stopping in the background or off-screen, restarting after recentering, the map rules, the Place lookup, and saving only the Place ID.
- **Demo build** (`npm run build:demo`, synthetic data, 390 px, no outside requests): [pin preview with location dot](pin-preview-390.png) · [compass while turned](compass-390.png) · [tapped point of interest](poi-preview-390.png) · [a kind of place lists don't cover](poi-unsupported-390.png). The demo map is a stand-in. Turning and point-of-interest taps were driven by script.

## Limitations and acceptance on iPhone
- **Real MapKit behaviour is untested here:** the two-finger rotation gesture, tapping Apple's own labels, and `PlaceLookup` responses need checking with the real MapKit JS on an iPhone. Check that labels are tappable at normal zoom, the compass shows and resets, the dot appears after location is allowed, and nothing prompts on opening Explore.
- **Coverage depends on Apple:** whether `PlaceLookup.getPlace(annotation)` identifies a feature varies. When it doesn't, the preview says so and offers Try again instead of Add to list. This needs MapKit JS 5.78.1 or later; earlier versions have no annotation lookup, so nothing would be saved from a tap.
- **The dot doesn't show heading or accuracy:** there's no direction cone or accuracy circle, and it doesn't follow the device until location has been allowed.
- **Apple requests:** each tap makes one `PlaceLookup` request, and Try again makes another. These count towards MapKit JS service usage. Answers are not cached between taps.
- **Corrections tested against stand-ins:** the corrections were tested with a MapKit stand-in and simulated app states. On an iPhone, check the lookup with real taps, that the dot stops in the list view and in the background, and that a permission change in Settings is picked up on resume. Both are in the cumulative checklist (`docs/release/consolidated/IPHONE_ACCEPTANCE.md`, CP25).
