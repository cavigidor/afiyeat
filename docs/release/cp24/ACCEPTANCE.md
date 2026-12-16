# CP24 checklist

CP24 starts from consolidated 1.1 candidate `7fdd4cceed7bb2c799492a79c82eb0a0178b4e01`. It is a separate release checkpoint. CP18 remains deferred.

## Browser demonstration

Run `npm ci` and `npm run build:demo`. Serve the demo build with `npm run preview -- --outDir dist-demo --host 127.0.0.1 --port 4181 --strictPort`. Open [the Manhattan fixture](http://127.0.0.1:4181/?reset&cp24#/my-list). This resets fixture data in the demo browser. The fixture offers 25 matching restaurants and a compatible shared list called Date nights.

1. Open Location and enter Manhattan. Optionally filter to the Dinner category.
2. Choose Select and review the current tab and All statuses scopes. Select the 25 matches and deselect any three.
3. Preview the 22 selected items in Share. Copy the formatted text and share or download the PDF.
4. Choose Create shared list, enter NYC Food Trip and select Alex. Review and confirm. Check the resulting list has the exact selection.
5. From the same selection, add to Date nights. Repeat the add and check that all 22 are already present.
6. In the scripted walkthrough, rename an item after opening confirmation. Confirm that the old review stays visible, the copy is rejected, and an explicit new review shows the updated name.

`node scripts/preview/cp24.mjs http://127.0.0.1:4181 /path/to/screenshots` runs the workflow and produces screenshots and a sample PDF. It uses the synthetic demo data and accepts an optional `CHROME_PATH` for Chrome.

## Backend review

Review [the CP24 database proposal](../../../db/proposals/cp24_selected_shared_items.sql) after CP15.1 shared lists V2, consolidated release gate 9c. The proposal is a standalone transaction. Apply it to isolated staging before considering a hosted rollout. Keep the receipt schema out of Supabase's exposed API schemas. The public function runs under the caller's permissions and the existing membership, block and visibility policies. The read-only review returns the selected item names, revisions, status and category mappings, and the destination name. Its version covers the transferable data and relevant settings. Copy runs the same plan under row locks and rejects a changed version before any writes. A lost response can be retried with the same reviewed request. Receipts and item origins stay in the private schema. Existing create, convert and edit calls retain their current behavior.

Run `npm test -- tests/cp24SelectedSharedItems.db.test.ts tests/cp24CopyReview.test.tsx tests/cp24LocationSelection.test.tsx` for the isolated migration replay and the review, status and export tests. The migration is applied twice in the replay. A modern personal item's current status uses the CP23 names and ignores stale legacy completion values. An unrecognized status is preserved as neither wishlist nor completed. The legacy field is consulted only when no current status ID is set. Shared statuses carry their configured meaning. The review shows the chosen destination status and category for each item. An unmatched category is shown as omitted. Items without a destination status of the same meaning are skipped and counted as unavailable unless already present. Before rollout, verify function grants and receipt-schema exposure on staging. Test simultaneous requests to an existing destination and a dropped response to a new creation through PostgREST. Verify both members and an outsider against staging RLS. The existing snapshots and the 1.1 backend rollout remain separate.

## Location and document rules

The filter uses saved location data and the same Apple lookup already used to display saved places. It adds no geocoding requests or persistent Apple data. Default exports use corroborated locality and region components plus explicit country names from saved addresses. The offline city index contains only names, administrative region names and country codes from the public-domain Natural Earth 5.1.2 populated-places release. It contains no coordinates or app data. Unknown or ambiguous components are omitted. Qualified postal aliases include US states, Canadian provinces and Australian states. The manifest uses the Natural Earth populated places ZIP with SHA-256 `cd149186f03d2603e0410da399b980a4357d0ac32d3a2305a49ed3dffcc41d7b`. [Natural Earth populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) · [USPS state abbreviations](https://pe.usps.com/text/pub28/pub28apb.htm) · [Canada Post province abbreviations](https://www.canadapost-postescanada.ca/cpc/en/support/articles/addressing-guidelines/symbols-and-abbreviations.page) · [Australia Post state abbreviations](https://developers.auspost.com.au/apis/shipping-and-tracking/reference/get-order)

Verified neighborhoods are exported when explicitly present in a qualified location. The NYC rules use qualified borough names and a published Manhattan ZIP list. A ZIP never supplies a neighborhood name. Similar street names and locations without a known city are not used to infer a borough. [NYC311 boroughs](https://portal.311.nyc.gov/article/?kanumber=KA-02877) · [NYC Manhattan ZIP map](https://www.nyc.gov/assets/finance/downloads/pdf/icap/maps/icap_manhattan.pdf) · [Choose Chicago neighborhoods](https://www.choosechicago.com/neighborhoods/) · [Tokyo visitor guide](https://www.gotokyo.org/en/destinations/western-tokyo/aoyama-and-omotesando/index.html)

The preview and document use saved item labels and eligible broad locality where explicitly known. Notes, ratings and typed full addresses are optional for the contributor's own items when the list shows those fields. Photos stay out of exports. Resolved Apple addresses and pins are excluded, and the collaboration copy uses only the saved Apple place identifier. [Apple Maps requirements](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)

## Physical iPhone acceptance

- Compare a narrow iPhone and a larger iPhone, with light and dark appearance, large text, VoiceOver and Reduce Motion. Check focus after entering selection and closing previews, filter keyboard behavior, and the last rows above the bottom action bar.
- Deny location permission. Filter by typed address, neighborhood, borough, city, region and country. Check a place saved from Apple Maps, cleared filters and map/list counts.
- Verify the exact 25-to-22 workflow in My Restaurants and a representative personal and shared preset. Check a list spanning several pages.
- Open the real iOS share sheet. Send the PDF to a consenting test recipient or save it locally. Check the preview, non-Latin names, activity cancellation, AirDrop or another installed target, text paste and temporary file cleanup.
- Test both members, a blocked collaborator, account switching during review, and revocation during foreground revalidation. Confirm a hidden or updated selection cannot send stale content. Change a selected item's status, a destination status meaning, a category name and the destination list name from another session while a review is open. Check that confirmation rejects each change and that the updated mappings appear only after explicit re-review. Verify retry and already-present counts in isolated staging.
- Verify an older client can still browse and edit both existing and newly copied shared lists. Check compatible preset and category/status mapping without generating visits, achievements or duplicate rows from retries.
