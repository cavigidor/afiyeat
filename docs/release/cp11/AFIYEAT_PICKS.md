# Afiyeat Picks: official curated collections (CP11)

## What it is
- **Afiyeat Picks** are collections chosen by Afiyeat. Every card and page shows the **Official Afiyeat** badge, the Afiyeat mark and an "Afiyeat Picks" header, so they're never mixed up with member lists.
- They show no curator name, follower counts, ratings, check-ins or reviews.
- **Where they appear:**
  - **Lists › Discover:** in their own section above community lists, with preset filters.
  - **Explore:** a small "Afiyeat Picks" pill in the header. It shows only when collections exist, and opens the current chip's collections when there are any.
  - **Explore › a list preset** (Movies, Books, …): that preset's collections, shown above "Yours".
  - **Pages:** `/picks?preset=<key>` and `/picks/<id>`.
  - No new tab, and the Home screen is not restored.
- **Saving:** each item has a **Save** button that opens Universal Quick Save.
  - It saves to a compatible list, or creates one from the preset and saves.
  - The item always goes in as something to try, never as visited, watched or read.
  - Only the name and Apple Place ID are copied. Editorial notes, ratings and statuses are not.
- **Apple Maps:** place details are looked up only when an item is opened, and shown with a compact Apple map. If they're unavailable, the item still shows its name and editorial note and can still be saved. No Apple data is stored, only Place IDs.

## How the owner publishes (later; nothing is published now)
**Prerequisites:**
- `db/proposals/official_collections.sql` is applied. It must come after `apple_maps_cache_access.sql`.
- The publishing account has the admin role (`PRODUCTION_CHECKLIST.md` step 5b).

**Steps:**
1. Sign in to the app with the admin account.
2. Create a list from the matching preset (for example, Coffee Shops). Add items with the normal editor, and write each item's **note** as its editorial blurb. Use only content you've verified and are allowed to publish: no copied third-party lists and no scraped content.
3. At the bottom of that list, the **Afiyeat Picks (admins only)** card lets you:
   - enter the title, a short description, the preset, the city and the cover, then choose **Make official (draft)**. This makes the list private, so it appears only as Afiyeat Picks.
   - check it at `/picks/<list id>`, where a draft is visible only to you, its editorial owner (CP15: not to other admins, and not after your admin role is removed).
   - **Publish**. A collection can't be published while it's empty. You can **Unpublish** or **Remove official status** at any time.
4. To update a collection later, edit the list's items. Changes show to everyone straight away.

**Security:**
- The server enforces everything.
- Only accounts with `user_roles.role = 'admin'` can designate or publish a collection, and only for lists they own. Nobody can grant themselves that role, and user metadata is never used.
- The `official_collections` table has no grants for app roles.
- Readers return **published** collections only; a draft only to its editorial owner (an admin who owns the list). Signed-out callers get nothing.
- CP15: an official list **stays private** — changing its visibility is refused until the designation is removed. Item notes are published as the editorial note, so write them for the public; owner-only details (hidden notes) are never published.
- CP15: your own Achievements and My Passport leave your official lists out (`my_official_list_ids`), and refresh when you designate, publish or unpublish.
- Items never expose ratings, statuses, completion dates, prices, photos or the curator's identity.

Not done in CP11: no official account, no collections in production, no scheduled posting.

## Demo collections
- Six sample collections exist only in the demo build (`src/demo/officialCollections.ts`): Coffee Shops, Things to Do, Date Night, Essential Movies, Books Worth Reading and Weekend Activities.
- Every place and title in them is invented, and each says it's a demo.
- The production build doesn't contain them. This is checked by a test and by searching the built files.

## Acceptance (final consolidated iPhone test)
The demo items are seen in the demo build. Production needs the proposal applied and at least one collection published.

- [ ] Lists › Discover shows Afiyeat Picks above community lists, with the Official Afiyeat badge, and the preset filters work.
- [ ] Explore shows the Afiyeat Picks pill. On Things to Do it opens Things to Do collections; on Books, the Books collection is listed above "Yours".
- [ ] A collection page shows its name, badge, description, preset and items.
- [ ] Opening a place shows its address with a small Apple map. With no connection, it says details aren't available, and Save still works.
- [ ] Save goes into an existing compatible list as "Want to …". With no such list, "Create … & Save" makes one. Nothing is marked done, and no rating is copied.
- [ ] A non-admin account sees no admin card and can't make a list official.
- [ ] An admin account can make a draft, sees it at `/picks/<id>`, and can publish and unpublish. Other accounts — including a second admin — never see the draft.
