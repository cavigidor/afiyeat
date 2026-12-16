# CP24 checklist

CP24 starts from consolidated 1.1 candidate `7fdd4cceed7bb2c799492a79c82eb0a0178b4e01`. It is a separate release checkpoint. CP18 remains deferred.

## Browser demonstration

Run `npm ci` and `npm run build:demo`. Serve the demo build with `npm run preview -- --outDir dist-demo --host 127.0.0.1 --port 4181 --strictPort`. Open [the Manhattan fixture](http://127.0.0.1:4181/?reset&cp24#/my-list). This resets fixture data in the demo browser. The fixture offers 25 matching restaurants and a compatible shared list called Date nights.

1. Open Location and enter Manhattan. Optionally filter to the Dinner category.
2. Choose Select and review the current tab and All statuses scopes. Select the 25 matches and deselect any three.
3. Preview the 22 selected items in Share. Copy the formatted text and share or download the PDF.
4. Choose Create shared list, enter NYC Food Trip and select Alex. Review and confirm. Check the resulting list has the exact selection.
5. From the same selection, add to Date nights. Repeat the add and check that all 22 are already present.

`node scripts/preview/cp24.mjs http://127.0.0.1:4181 /path/to/screenshots` runs the workflow and produces screenshots and a sample PDF. It uses the synthetic demo data and accepts an optional `CHROME_PATH` for Chrome.

## Backend review

Review [the CP24 database proposal](../../../db/proposals/cp24_selected_shared_items.sql) after CP15.1 shared lists V2, consolidated release gate 9c. The proposal is a standalone transaction. Apply it to isolated staging before considering a hosted rollout. Keep the receipt schema out of Supabase's exposed API schemas. The public function runs under the caller's permissions and the existing membership, block and visibility policies. It accepts an exact selection and the row revisions that were reviewed. It records receipts and item origins in the private schema. Existing create, convert and edit calls retain their current behavior.

Run `npm test -- tests/cp24SelectedSharedItems.db.test.ts` for the isolated migration replay, including application of the proposal twice. Before rollout, verify function grants and receipt-schema exposure on staging. Test simultaneous requests to an existing destination and a dropped response to a new creation through PostgREST. Verify both members and an outsider against staging RLS. The existing snapshots and the 1.1 backend rollout remain separate.

## Location and document rules

The filter uses saved location data and the same Apple lookup already used to display saved places. It adds no geocoding requests or persistent Apple data. The NYC rules use qualified borough names and a published Manhattan ZIP list. Neighborhood names must be present in the available address. A New York City address alone does not imply Manhattan. Similar street names and locations without a known city are not used to infer a borough. [NYC311 boroughs](https://portal.311.nyc.gov/article/?kanumber=KA-02877) · [NYC Department of Finance Manhattan ZIP map](https://www.nyc.gov/assets/finance/downloads/pdf/icap/maps/icap_manhattan.pdf)

The preview and document use saved item labels and eligible broad locality where explicitly known. Notes, ratings and typed full addresses are optional for the contributor's own items when the list shows those fields. Photos stay out of exports. Resolved Apple addresses and pins are excluded, and the collaboration copy uses only the saved Apple place identifier. [Apple Maps requirements](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)

## Physical iPhone acceptance

- Compare a narrow iPhone and a larger iPhone, with light and dark appearance, large text, VoiceOver and Reduce Motion. Check focus after entering selection and closing previews, filter keyboard behavior, and the last rows above the bottom action bar.
- Deny location permission. Filter by typed address, neighborhood, borough, city, region and country. Check a place saved from Apple Maps, cleared filters and map/list counts.
- Verify the exact 25-to-22 workflow in My Restaurants and a representative personal and shared preset. Check a list spanning several pages.
- Open the real iOS share sheet. Send the PDF to a consenting test recipient or save it locally. Check the preview, non-Latin names, activity cancellation, AirDrop or another installed target, text paste and temporary file cleanup.
- Test both members, a blocked collaborator, account switching during review, and revocation during foreground revalidation. Confirm a hidden or updated selection cannot send stale content. Verify retry and already-present counts in isolated staging.
- Verify an older client can still browse and edit both existing and newly copied shared lists. Check compatible preset and category/status mapping without generating visits, achievements or duplicate rows from retries.
