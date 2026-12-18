# CP25 · Explore map usability

Branch `feat/cp25-explore-map`, based on release-blocker head `c3f923893d8f830e587adf1999203e34654a78d2` (PR #30). App code only: no database proposal, Edge Function, secret or configuration change. PRs #29–35 and the production migration candidate are unchanged.

## What changed
- **Selectable places.** Explore's own pins keep working as before (saved, Afiyeat and Apple results).
  - Apple's points of interest on the map can now be tapped too (MapKit JS `selectableMapFeatures`: points of interest only). Apple's own place card stays off, and the app's preview opens instead.
  - A tapped place that is already one of Explore's pins opens that pin, so there is one preview per place.
- **Preview.**
  - **Contents:** the name, the category and the address. The address comes from Apple's `PlaceLookup` by Place ID and shows "Loading address…" until it arrives.
  - **What you and others saved:** where you saved the place, and anything Afiyeat members shared about it.
  - **Attribution and actions:** "Place details from Apple Maps", directions, and a full-width **Add to list** (or **Add to another list**) as the main action.
- **Save flow.**
  - **Same flow as before:** the existing quick-save sheet (`QuickSaveSheet` → `listItemSave`), with its preset detection and duplicate checks.
  - **List type:** a tapped place outside the current chip's categories starts from All Places, so its own Apple category picks the list type.
  - **Places not saved from the map:**
    - A feature with no Apple Place ID isn't offered for saving, because only the ID may be stored.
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
Nothing from Apple is stored. Tapped-place details and the address lookup live in memory: component state, plus React Query for 10–15 minutes. Saving keeps only the Apple Place ID (`placeColumnsForSave`), and a test checks that the address and coordinates are dropped. The `apple-maps` function, `APPLE_PLACE_CACHE_HOURS=0`, step 8 and the retention plan are unchanged. The followed location only draws the dot: it is not stored or sent anywhere (recentering searches the area around you, as before).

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
- **Coverage depends on Apple:** whether Apple returns a Place ID for a feature varies. Features without one show a note instead of Add to list.
- **The dot doesn't show heading or accuracy:** there's no direction cone or accuracy circle, and it doesn't follow the device until location has been allowed.
- **Apple requests:** each tapped place with an ID makes one `PlaceLookup` request (cached in memory for the session), which counts towards MapKit JS service usage.
