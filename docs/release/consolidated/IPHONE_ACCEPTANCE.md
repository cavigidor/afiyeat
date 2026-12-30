# Afiyeat 1.1 • Cumulative iPhone acceptance

**Pending physical testing.** CP1–17 and CP19–27, including CP15.1. CP18 remains deferred. Build readiness for CP1–27 is in [native-build readiness](NATIVE_BUILD_READINESS.md). Use one results copy per device and build outside any release checkout. Follow [release gates and build instructions](RELEASE_READINESS.md) first. This sheet grants no permissions.

| Record before testing | Value |
|---|---|
| Full approved SHA, version, unique build, receipt or artifact ID | |
| Bundle ID, team, entitlements, signing and install channel | |
| iPhone model, iOS, free storage, battery and thermal state | |
| Tester, date, network, old client build, prior install vs clean | |
| Confirmed backend ref and approved SQL, including 3a, 9c and 9e, functions and provider stages | |
| Synthetic account aliases and baseline counts | |
| Xcode memory and GPU capture, Safari Timelines and redacted evidence folder | |

**Set up** two dedicated accounts A and B on separate devices, C as outsider, and a separate disposable deletion account D. Seed only under approved test conditions. Keep a before record of old lists, visit dates, private fields and photo counts. Include duplicates, undated items, all presets, a legacy shared list and one with 4 photos. Use an older client on a separate device. Exercise an upgraded installation and a clean installation separately. Use a small screen and the oldest supported device available for stress testing. Record gaps.

**Record** P, F, BLOCKED or N/A plus evidence and defect ID against every row. For checkboxes, check only a pass and append the outcome on all others. Missing configuration or approval means BLOCKED. N/A needs a PM reason. Repeat failed rows on a pinned fix and preserve original results. Never record credentials, addresses, photo links or real account identifiers.

**Stop release** for any privacy leak, wrong-account action, consent bypass, data loss, false success, unrecoverable launch, broken upgrade, crash, inaccessible critical path or memory instability. All W rows and M05, M06, M08 and M10 are mandatory gates. Resolve or obtain explicit PM disposition on all remaining failures and gaps. Browser checks cannot sign off the device.

**Prerequisites** DB numbers refer to the [deployment order](RELEASE_READINESS.md#hosted-sequence). Auth requires provider setup. Use isolated fixtures for fault injection, editorial publishing and moderation. Never publish test material to real users. Keep delivery tests blocked until separately authorized for one device. Disable scheduling throughout. Run irreversible flows last and only with dedicated test accounts, explicit approval and a verified backup.

## Launch and routing • CP21

- [ ] Cold start while signed out, with a valid session and with an expired session. Check approved native launch artwork and one logo reveal. Expect Picks, Explore or recovery/sign-in respectively, without a flash of another account or a forced wait.
- [ ] Fail or stall session resolution, retry, then deliver the earlier result last. Recovery must work without erasing credentials. Sign out or change accounts during the wait. The newer identity wins.
- [ ] Open a valid list link cold and warm, then a deleted item and a link for a different account. Allow setup to finish first. Show only authorized content, consume the destination once, and leave Back usable. Check a notification tap the same way when delivery is authorized.

## 1. Installation and existing-account continuity (do first)
- [ ] After approved upgrade the app opens, named "Afiyeat", and you're still signed in to your existing account.
- [ ] Your restaurants, lists (Lists V2 and legacy), photos, notes, ratings, visit dates, followers, Passport stamps, recipes and achievements are all still there.
- [ ] Sign out, sign back in with email and password. Forgot password sends a code.
- [ ] Turn the phone to airplane mode, open the app — it shows an error/retry, not empty lists. Back online — data returns.

## 2. Navigation and Explore (CP1, CP3)
- [ ] Tabs — Explore, Lists, Activity, Profile. Explore is the landing screen. No events rail, Events chip or "Search events" row (CP1).
- [ ] Explore opens on the map. Chips work. "Search this area" works after moving the map. Afiyeat ratings show on community places.
- [ ] **Real MapKit search (mandatory)** search "coffee" and a place name near you — real Apple results appear on the real map.
- [ ] Map ↔ list — list rows show names (no Apple addresses). Tapping opens the place on the map.
- [ ] An iPhone list preset (e.g. Movies) — your items, community lists. If Afiyeat Picks exist above, the empty message says "Nothing else to explore yet".
- [ ] At the bottom of long screens, content scrolls clear of the tab bar and the home-indicator safe area (Explore list, Lists, My Passport, Profile).

## 3. Lists, presets and item management (CP2, CP5, CP9)
- [ ] New List shows all 14 presets. Toggle chips during creation and verify each list has only the selected options. At least one status must remain.
- [ ] Customize a list (fields, statuses, categories). Existing custom and legacy lists open and edit normally.
- [ ] Owner-only details (e.g. Roaster, Cuisine) show only to you. Another account viewing a shared list doesn't see them.
- [ ] **(DB 3a)** Hide a field on a list, edit an item, show the field again — the old value is still there (hidden notes preserved).
- [ ] Mark a My Restaurants place Been There with a visit date. Edit it — the date stays.
- [ ] Change a status and undo where offered. Verify the original details return. Delete a disposable item and check that it disappears from the list and counts.

### Preset matrix

In **each** preset create a list, add a wish, edit a preset field, filter, change view where supported, mark done, reopen, undo and check persistence. Check the label, categories, status meaning, price or rating style and available views against the preset configuration.

| Preset | Create and edit | Status and reopen | Evidence |
|---|---|---|---|
| Restaurants | | | |
| Drinks | | | |
| Coffee Beans | | | |
| Movies | | | |
| Stores | | | |
| Travel | | | |
| Coffee Shops | | | |
| Shows | | | |
| Books | | | |
| Concerts | | | |
| Wines | | | |
| Beers | | | |
| Bars & Nightlife | | | |
| Things to Do | | | |

## 4. Apple Maps, search and Quick Save (CP3, CP4, CP15)
- [ ] Search tab → places — names only plus "Results from Apple Maps". Tap → save sheet.
- [ ] Add place pickers show name and address (to tell branches apart) with "Results from Apple Maps".
- [ ] Quick Save from a map pin, a list row and a search result — one tap saves to the suggested list as a wish ("Want to …"), never as done. Saved marker appears. Undo removes only that item.
- [ ] Saving the same place twice says it's already there. Two branches of a chain (different places) both save.
- [ ] **(DB 8+11e)** Open a saved Apple-only place in a list — address appears **with** a compact Apple map. List cards show only addresses you typed.
- [ ] After 9d, test in Safari. Place links require sign-in. List previews require both switches. A public recipe still opens.

## 5. Photos and data preservation (CP9)
- [ ] Add photos to an item up to the five-photo picker limit. An item that already has more than five keeps all of them.
- [ ] Turn airplane mode on mid-upload — the failure is reported and retry works. Nothing already saved is lost.

## 6. Achievements and My Passport (CP6, CP13)
- [ ] Achievements show progress matching your history. Earning one shows a celebration once.
- [ ] Switch to another account and back — no celebration replays, and each account sees only its own progress.
- [ ] Profile → My Passport (above Achievements) shows a preview. "Invite friends" (the referral Afiyeat Passport) is a separate card and still opens `/passport`.
- [ ] My Passport — items saved, experiences completed, list types explored, countries visited. Breakdown bars open the right lists. Drinks/wines/beers/bars marked * and not in totals.
- [ ] Change an item to done, then Undo — numbers update both ways.
- [ ] A list status called "Seen" or "Went" counts as done in Achievements and My Passport (CP15 shared vocabulary). "Seen it" or "Loved it" does not.

## 7. Apple Notes import (CP12, CP15)
- [ ] Lists → New list → Import a list — paste a Notes list (with a title line, checkboxes, an indented line and a very long line). Review — title suggested as the list name, with "Import it as an item too". Indented/long lines kept for review and saying why. Nothing saved yet.
- [ ] Import into a new list, then the same paste into the same list again — second time, items are "already there".
- [ ] Ticked items go to the done status only after you confirm the mapping. No visit/completion dates are invented.
- [ ] During a long import tap Stop — the result says what was imported, what wasn't attempted, and that nothing was removed.
- [ ] Turn airplane mode on mid-import, then retry — the result distinguishes imported / already there / failed. No duplicates appear.

## 8. Surprise Me (CP14, CP15)
- [ ] Lists → Surprise me — only types and lists with wishlist items appear. Anything never picks a drink, wine, beer or bar. Choosing Wines does.
- [ ] A thing saved in both a Bars list and a Restaurants list can still come up under Anything (from the Restaurants list).
- [ ] Surprise me again never repeats the previous pick (with 2+ choices). One choice says it's the only one.
- [ ] View item opens the item in its list (preset list, legacy list, My Restaurants) on its own status. Nothing duplicated or marked done.
- [ ] Mark the picked item done or delete it, reopen Surprise me — it's no longer offered.
- [ ] Settings → Accessibility → Motion → Reduce Motion on — no shuffle.
- [ ] From a list's … menu → Surprise me — only that list.

## 9. Official Afiyeat Picks (CP11, CP15)
- [ ] **(DB 9b)** With nothing published — no Picks anywhere, nothing broken.
- [ ] **(DB 9b + 5b)** In isolated fixtures only, as the editorial owner admin, select Make official. The list becomes private. Verify Publish requires items. Another account sees it. A second admin account does **not** see your drafts.
- [ ] **(DB 9b)** Try to change that list's visibility — you're told it stays private until the designation is removed.
- [ ] **(DB 9b)** Save an item from a Pick — it lands as a wish, never as done. Offline, the item says details and saving need a connection.
- [ ] **(DB 9b)** Your own Achievements / My Passport don't count your editorial list.
- Don't publish test or demo content to real users.

## 9a. Compact add/edit editors (CP15.1)
- [ ] Add place (My Restaurants), Edit place, Universal Add (+), add/edit on a preset list (e.g. Books), add/edit on a shared list — each fits on one screen on your iPhone with the keyboard closed. Cancel and Save stay at the top.
- [ ] Name field searches Apple Maps. Picking a result fills name and location. Location, Notes, Photos, Details and Cuisine rows open their own page. Back keeps what you typed.
- [ ] Status is one tap (segments). Categories are chips. Price and rating sit side by side. Tap the chosen price again or the rating value to clear it.
- [ ] Open the keyboard in Name and in Notes — the field stays visible above it and Save is still reachable. Repeat with Settings → Accessibility → Larger Text at a large size — the body scrolls, Save stays put.
- [ ] Change something, tap Cancel — "Discard changes?" appears. Keep editing keeps it. Cancel with no changes closes at once.
- [ ] Turn on airplane mode, save — an error in the editor with Try again, nothing lost. Turn it off, Try again saves once.
- [ ] An item with more than 5 photos (if any) — all still show. Adding is blocked until below 5.

## 10. Friends, shared lists and referrals
- [ ] Follow/unfollow, private-profile requests, Activity feed.
- [ ] Two-person shared lists — open, add, mark visited, both people see it.
- [ ] Shared list screen (CP15.1) — same look as your own lists — status tabs with counts, search, sort, List/Cards/Map, quick add bar. An existing shared list shows all its To Go and Been There items. Been There items keep their visit dates.
- [ ] **(Legacy fixture before 9c)** Customize on a shared list offers only the name and explains the rest needs an update. Older shared lists keep working on the website and on the old app.
- [ ] **(DB 9c)** Customize a shared list — icon, fields, rename "Been There" to "Loved it", add and reorder a status, add categories. On the **other person's phone** the same changes appear. Renaming keeps every item where it was. A status that is the last "done" one can't be deleted. Deleting another status asks and moves its items.
- [ ] **(DB 9c)** Filter by a category and by "No category". Search. Sort by rating.
- [ ] **(DB 9c)** Hide Notes, Price, Rating, Location and Photos. Edit the same item from the older app. Turn each field back on and check that the original values return.
- [ ] **(DB 9c + 11f)** Both members add photos at the same time with four already attached. Only one new photo attaches. Delete a photo, item and list in turn. Confirm each committed deletion queues its files and cleanup finishes.
- [ ] **(DB 9c + 11f)** Check third-account, blocked and moderation-hidden access. New signatures are denied. A previously issued bearer URL can still work until it expires. Check expiry after 60 seconds and switch accounts while a signature request is pending.
- [ ] **(DB 9c)** Universal Add (+) into the shared list shows its statuses and categories. Quick Save from Explore into it lands in its first "want to" status, "Added by You".
- [ ] **(DB 9c)** Convert a personal list with a completed status first, a wishlist status last and one custom status. Choose a meaning for the custom status and check the categories and the original dates, including null. Interrupt the response and retry. Verify the same shared list opens and the personal list stays unchanged.
- [ ] **(DB 9c)** Convert with and without opt-in notes and photos. Interrupt a photo transfer, then retry. Check that only the chosen notes and photos are shared and that the same photo appears once.
- [ ] **(DB 9c)** Edit a completed item with no visit date, including from an older client. Rename, reorder and move between completed statuses. The date stays blank. Move an undated wishlist item to done and confirm that only this explicit transition stamps it.
- [ ] **(DB 9c)** Both members open the same editor. Save changes in different fields, then try changing the same field from both devices. Independent edits should survive. A conflict should keep the second editor’s unsaved input.
- [ ] Invite link and referral stamps. Another profile shows a referral count, not your stamp records [DB 9].
- [ ] Recipes — open, save, scan a recipe photo.

## 11. Feedback (CP7)
- [ ] **(DB 5a)** Profile → Shape Afiyeat — send an idea, a list-type request and a bug. Each sends once (double-tap safe).
- [ ] **(DB 5a+5b)** As the owner admin, read them. An ordinary account can't read any (including its own — insert-only by design).

## 12. Notification consent and delivery (CP8)
- [ ] Fresh install — the native permission dialog appears once on first launch.
- [ ] **(DB 6a)** Profile → Notifications — explicit engagement consent off by default. Individual switches and the global push switch save.
- [ ] **(Push/TF)** Only after separate §14 approval, with one test account and exactly one device, verify that a social push arrives and opens the right screen. Targeted daily test arrives. Switch off → nothing. Sign out → nothing. Other account signed in → nothing for the first.
- [ ] **(Push/TF)** TestFlight build — push uses production APNs.
- Keep the daily 7 AM / 8 AM / 5 PM schedules off. The additional reminder remains deferred.

## 13. Apple and Google sign-in (CP10, CP15)
- [ ] Before configuration — email only, no Apple/Google buttons.
- [ ] **(Auth)** "Sign in with Apple" and "Continue with Google" appear. Never Google without Apple. Nothing cut off at small widths.
- [ ] **(Auth)** New Apple account (also with Hide My Email) — setup and Terms first. No push registration, timezone sync or invite claim before setup.
- [ ] **(Auth)** Google new account. Cancel halfway returns to Sign In without an error.
- [ ] **(Auth)** Existing email account → Sign-in methods → connect Apple and Google — same account, all data kept. Sign in with Apple later → same account.
- [ ] **(Auth)** Accidental empty second account — "Already have an Afiyeat account?" discards it safely.
- [ ] **(Auth+DB 11c)** Settings → Sign in with Apple → Afiyeat → Stop Using — the app signs out within about the token lifetime (up to an hour — tokens aren't revoked instantly). Email sign-in still works.

## Guest, public web and appearance • CP16, CP17, CP19

- [ ] In Safari at phone width check the public homepage, interests, Picks, sign-in, privacy, terms and support links. With no approved content or a failed refresh, the Picks section disappears. Check the public link preview in a private draft without sending it.
- [ ] Signed out, browse Picks and search for A. Check short inputs, no results, filters, Show more across 20 items, Back and repeat visits. Test profile only, list only, both switches, then private and off. Only public, eligible, doubly opted-in lists show names and categories. No private notes, addresses, coordinates, photos or place IDs.
- [ ] With isolated editorial fixtures test draft, published, approved, hidden and unpublished states. An ordinary member cannot approve. A mismatched owner item never contributes to detail or count. On refresh a revoked collection disappears, including a later page and open Quick Save.
- [ ] Sign in after Save or Follow. Recheck destination and identity, require deliberate confirmation and never replay after sign-out. Compare a blocked signed-in viewer with an anonymous reader of public material.
- [ ] Switch light/dark and Larger Text on every major flow. Check Host Grotesk, sign-in Poppins, accented names, contrast, keyboard, safe areas, VoiceOver labels, hit targets and Lists Grid/Rows persistence.

## Revalidation and interrupted work • CP20

- [ ] Put personal data in cache. Go offline, switch tabs and foreground the app. Keep personal history and scroll position. On a cold miss show Retry. Reconnect, verify a single refresh of visible stale data and no automatic Apple search.
- [ ] As A open B's shared item. In separate runs interrupt opening, viewing, dismissal, photo access, comments, editor and menus. With B block A or delete the test item. Trigger foreground refresh, delay its response and then fail it. At the start of the required check hide protected titles, counts, rows, photos and overlays. No stale touch, focus or VoiceOver access. Time from server revalidation, since a remote change alone sends no instant signal.
- [ ] Restore access and retry. No item or overlay reopens on its own. Manually reopen the same item under A and check A's typed name, notes or comment. Never restore protected originals or another user's draft. Check that deleted items stay gone. Repeat for profile privacy, public lists, moderation and link previews.

## My World • CP22

| ID | Action | Expected | Result and evidence |
|---|---|---|---|
| W01 | **Rotation** drag slowly and quickly in all directions, then flick | It follows the finger with no visible stutter, coasts briefly after a flick and stops by itself. Aim for ~60 fps. Record the Safari Timelines frame rate while dragging. | |
| W02 | **Pinch to zoom** in and out, inline and expanded | Zoom is smooth and centred. At closest zoom the relief is sharp enough at Standard, and visibly sharper at High. | |
| W03 | **Scrolling past the inline globe** start vertical swipes on the globe | The page scrolls and the globe doesn't turn. A horizontal swipe turns it. Pinch works inline. | |
| W04 | **Expanded globe** open it, drag, pinch, tap a country, close | Every gesture belongs to the globe, Close returns to the page, and the view is kept. | |
| W05 | **Country selection** tap large countries, islands (Japan, Indonesia, Fiji), and microstates through Search (Vatican City, Monaco, Malta) | The right country is selected each time. Details show the right counts, and the items open the right records. | |
| W06 | **Colour changes** all six colours, a custom colour, Reset | Changes are instant with no reload, and stay distinguishable from the land in light and dark. The colour persists after relaunch. | |
| W07 | **Terrain detail** switch Standard ↔ High several times | Camera, category and colour stay put. Memory steps up at High and drops at Standard without growing on successive swaps. | |
| W08 | **Frame responsiveness and memory** | Record the app's memory with My Passport open (Standard and High) and after closing it. No memory warnings, and no WebGL context loss during normal use. | |
| W09 | **Repeated opening and closing** open My Passport and go back, 20 times | Memory returns to about its starting level, the globe appears each time, and nothing slows down. | |
| W10 | **Backgrounding** with the globe open, background the app (Home), wait 1 minute and return. Lock and unlock the phone. Get a call or open Control Centre mid-drag | No drawing while backgrounded (Xcode GPU at 0). The same view on return. An interrupted drag selects nothing, and the next tap works. | |
| W11 | **Context recovery** open several heavy apps, then return to Afiyeat with My Passport open | Either the globe is intact, or it shows "Restoring the globe…" and comes back at Standard. After repeated losses, the country list appears instead and keeps the counts and details. | |
| W12 | **Real experience updates** mark a Travel item Visited. Set it back to Planned. Change its Country. Delete it. Delete one of two copies of a place. Add a new visited place | Each change shows on the globe and in the counts shortly after you return to My Passport, without a restart and without moving the camera. | |
| W13 | **Account switching** with My World open on account A (a country selected), sign out and sign in as B | B sees only B's countries, with no selection or details from A and a fresh camera. Then sign back in as A — A's countries return, and B's never show. | |
| W14 | **Light / dark** (switch in Control Centre with the globe open) | The page, sheets and controls follow the setting while the globe keeps its own colours. No white flash. | |
| W15 | **Reduce Motion** (Settings → Accessibility → Motion) | No fly-to animation (it jumps there) and no fling. Everything else works. | |
| W16 | **VoiceOver basics** | The globe announces its summary. "Find a country" and the country list are fully usable. Every country and its items can be reached without the globe. | |

- [ ] Trace cold initialization, rapid Standard → High → Standard and recovery. Interrupt each with Home and lock. Expect zero background draws/uploads, final Standard, accurate displayed quality and bounded retries. Record peak, settled and post-close MiB, frame rate and warnings. Repeat on weak hardware and under memory pressure.
- [ ] Use duplicates with missing and conflicting countries and different completion. Check the contributing link, delete that record and retest. Counts and achievements keep their existing rules.
- [ ] Switch A → B → A without opening My World as B. Expect a fresh camera, no previous selection and retained device appearance preferences.

## Motion and accessibility • CP23

| ID | Action | Expected | Result and evidence |
|---|---|---|---|
| M01 | **Forward and back navigation** Lists → a list. Profile → My Passport and → Achievements. Search → a profile. Picks → a collection. Go back each time with the in-app back button. | Forward pushes in from the right and back returns from the left. Both feel immediate and never wait for the animation. There is no flicker or blank frame. The iOS edge swipe does nothing unusual (it is not enabled in this build). | |
| M02 | **Rapid bottom-tab switching** tap Explore → Lists → Activity → Profile → Lists as fast as possible, then tap a list. | Each tab appears at once with a brief fade, never a slide. The final screen is fully visible and takes the next tap. Nothing is left half-transparent or offset. | |
| M03 | **Scroll preservation** scroll Lists and Explore partway, switch tabs, open a list and come back. | Each tab returns to where it was left. Filters and the selected category are unchanged. | |
| M04 | **Segmented controls** Lists Mine/Shared. A list's status segments. Grid/Rows. My World's categories. The editor's segments. | The highlight slides between options. Text never moves or reflows. Rapid taps end on the last choice. | |
| M05 | **Sheet opening and dismissal** open an item. Dismiss it by tapping outside and by swiping down. Open several items quickly. | It rises smoothly and falls away naturally, with no bounce. A sheet that is closing can't be tapped. No stale sheet or backdrop remains. | |
| M06 | **Privacy on dismissal** Have B block A or delete the selected item. Trigger a recheck during dismissal. Separately sign out while it is open. | The recheck or local sign-out immediately removes protected content without a lingering snapshot. Restoring access leaves the sheet closed. | |
| M07 | **Compact editors and keyboard** + to add. An item's Edit. Type, open the keyboard and dismiss it, open secondary pages (Notes, Details) and come back. Add a photo and watch its progress. Save once with flight mode on (it fails) and once with it off. Cancel with unsaved changes, then open and close the editor five times. | The editor rises with the same size as before, and Save stays visible above the keyboard. Secondary pages slide and keep what was typed. Photo progress shows. A failed save keeps the editor open with everything typed. The unsaved-changes question still comes first. Focus returns to the screen after closing. Safe areas are respected on Face ID iPhones. | |
| M08 | **Confirmed completion feedback** move an item to its done status (Tried, Visited…), on a personal list and on a shared list with a renamed done status. Repeat with flight mode on. Have the other member complete an item while you watch. | On a confirmed save the done status gives one brief check and one success haptic. With flight mode on there is no check and no haptic, only the error. Another member's change produces no feedback on your phone. | |
| M09 | **Native haptics** item completion, achievement unlock, delete. | Each gives exactly one appropriate haptic, never doubled or late. | |
| M10 | **Reduce Motion** turn it on in Settings → Accessibility → Motion, before launching and again while the app is open (switch apps mid-navigation). | Nothing slides or scales. Screens and sheets change at once, and indicators jump. Turning it on mid-transition leaves the screen fully shown and usable. Turning it off restores motion without a restart. | |
| M11 | **My World compatibility** open My Passport → My World. Rotate, pinch, switch categories, open Globe appearance, switch Standard ↔ High. Leave and return. | The camera stays put, gestures work and UI motion adds no reload or memory growth. | |
| M12 | **Light and dark** repeat 1, 5 and 7 in each appearance, and switch appearance in Control Centre mid-use. | Indicators, sheets and backdrops look right in both. There is no flash. | |
| M13 | **Overall responsiveness** use the app normally for 5 minutes. | Nothing ever waits for an animation. Taps respond immediately, and nothing feels slow or decorative. Note any stutter with the Timelines frame rate. | |

- [ ] Interrupt a push via Control Centre with the document still visible. No animation keeps running. Resume and navigate immediately. Dismiss via Escape on a hardware keyboard. Focus returns to the opener or selected status when the row moved.
- [ ] During a delayed save close and reopen the same item, change account, delete it or reject the request. Retry after failure. Check zero-row responses in an isolated fixture. No false or late success. Undo or select another status before feedback ends and check it clears.

## Bulk list actions • CP24

Run [CP24 physical acceptance](../cp24/ACCEPTANCE.md#physical-iphone-acceptance) on an approved device and backend. Use only synthetic saved places and consenting test accounts.

- [ ] **Location and layout**. With device location denied, filter on a personal and a shared list. Check borough, neighborhood, city, qualified region alias, country and address searches. Combine search, category and status, clear the filter, and compare list, cards and map counts. Check VoiceOver, large text, focus, light and dark appearance, Reduce Motion and bottom-bar safe areas.
- [ ] **Exact selection**. On My Restaurants, find the 25 Manhattan fixture matches across pages, select all and deselect three. Count updates immediately. Confirm changing the scope clears the old selection and no filtered-out item enters the document or shared list.
- [ ] **Native share**. Preview and share the same 22 via the iOS share sheet. Check cancel, saved PDF, copy/paste, non-Latin names and consent for optional details. Private fields and Apple-resolved addresses stay out of the default document.
- [ ] **(DB 9c + 9e) Collaboration**. Create an exact 22-item shared list, then add the same selection to a compatible existing list. Repeat the add and verify duplicate reporting. Check partner edits, status meaning and categories, source-list preservation, and that no new visit or achievement is recorded.
- [ ] **(DB 9c + 9e) Review integrity**. Change an item, mapping or destination during review, and block the collaborator before a second confirmation. Require fresh review or deny access before any copy. Retry an interrupted response and check one committed copy. Test sign-out and account switching with a preview open.
- [ ] **(DB 9c + 9e) Older-device compatibility**. On the approved older client, read and edit both an existing shared list and a CP24 copy. Verify prior visit dates, hidden values, and existing notes and photos. Confirm the current client still sees the right status.

## Explore map • CP25

Uses the real MapKit JS (5.78.1 or later) on the device. Steps are marked **[corr]** where they check the 18 Dec corrections. Details are in [CP25 README](../cp25/README.md).

- [ ] **Rotation and compass.** Turn the map with two fingers. The compass appears while it's turned, and tapping it resets north. Other maps stay north-up.
- [ ] **[corr] Tap an Apple point of interest** (a café label, say).
  - While Apple identifies it, the preview shows "Finding this place in Apple Maps…" and a disabled Finding place… button. Saving can't be started.
  - Then the address and Add to list appear. Save it, and check that the saved item opens and has no address or coordinates copied from Apple.
- [ ] **[corr] A tapped label that is already a result or a saved place** opens that pin's preview. There is never a second preview for the same place.
- [ ] **[corr] Tap two labels quickly**, then a third and close it straight away. Only the latest tap's preview shows, and nothing reappears after closing.
- [ ] **[corr] Lookup failure.**
  - In airplane mode, tap a label: the preview says Apple couldn't identify it and offers Try again.
  - Back online, Try again leads to Add to list.
  - An ATM shows "Afiyeat's place lists don't include this kind of place".
- [ ] **[corr] Location only on the map.** With location allowed:
  - The dot follows you on the Explore map.
  - In the results list, a list chip (Movies), another tab, or the background, the location indicator in the status bar goes away within a few seconds. Back on the map, the dot returns with no prompt.
- [ ] **[corr] Permission withdrawn.** In Settings → Afiyeat → Location, choose Never, then return. The dot is gone, and no prompt appears until you tap recenter, which asks (or shows the "Location is off" dialog).
- [ ] **[corr] Account switch.** Sign out and in as another test account. No dot or position from the first account shows before the new one's permission is checked.

## My World by place and geographic fields • CP26

Details are in [CP26 README](../cp26/README.md). Use synthetic items.

- [ ] **Browse without typing.** Open Country on a Travel item, scroll to Italy, tap its count and choose Tuscany. Scrolling a long list stays smooth.
- [ ] **Suggestions.**
  - Sassicaia → Tuscany, Italy, and Pinot Noir → nothing.
  - Anatolia Turkish Grill → Türkiye; Ethiopia Yirgacheffe → Yirgacheffe, Ethiopia.
  - Use, Change and Clear all work.
- [ ] **[corr] Unresolved subregion.**
  - A trip named "Hidden village, Italy" gets no suggestion. Typed as its Country, it shows "Not a place Afiyeat can map", and Italy is not shaded on My World.
  - A trip with Country "Italy" does shade Italy.
- [ ] **Approximate areas.** Bordeaux, Burgundy and Rioja are hatched, with the on-globe chip. Napa says "No map boundary".
- [ ] **Passport agreement.** Countries visited on My Passport equals the Travel tab's count, and a "Middle East" trip adds no country.
- [ ] **[corr] Quick Save geography.**
  - Quick Save a Turkish restaurant and accept "Cuisine: Türkiye?". It appears on the item.
  - Repeat, but enter a different cuisine on the item before tapping Add: the item keeps your cuisine.
- [ ] **[corr] Import geography.** Import Apple Notes with suggestions ticked. Hide the Region field on the Wines list mid-import: the hidden field gets no value.
- [ ] **Globe gestures.** One finger turns, pinch zooms and taps pick the place. The page scrolls beside the globe. Expand and close fullscreen.

## Google Maps import and export • CP27

Details are in [CP27 README](../cp27/README.md). Use a test Google account with a few saved lists of real, public places (no personal addresses), and a test Afiyeat account.

- [ ] **Takeout export.** In Safari, open takeout.google.com from the sheet's link. Deselect all, tick only **Saved**, export one .zip and download it to Files.
- [ ] **Choose the file.** Lists › New list › **Import from Google Maps** › Choose the Takeout file. The iPhone file picker opens; the .zip is read without delay and your saved lists appear with their place counts.
- [ ] **Unrelated or broken files.** Choosing a PDF, a photo or a full Takeout archive with no "Saved" shows a plain message and imports nothing.
- [ ] **[corr] A full Takeout archive with Saved inside.** Only the Saved lists appear. A note says how many other files weren't opened. Nothing from Mail, Contacts or other products shows anywhere.
- [ ] **[corr] Large archive.** Choose a Saved export of several large lists. The screen stays responsive (scroll the sheet while "Reading on this phone…" shows), and **Stop reading** returns to the start at once. Lists over 5 MB, or past 20 MB in total, are named as left out.
- [ ] **[corr] Separate lists.** In Files, unzip the export, open `Takeout/Saved`, and choose two `.csv` lists at once. Both appear.
- [ ] **Choose and review.** Deselect all lists, pick two, then review. Search, filter by list, Select all / Deselect all (they act on what's shown), untick single places.
- [ ] **[corr] Every place reviewable.** With more than 300 places, **Show more** appears until every row is shown; untick the last one individually.
- [ ] **Same place in two lists.** A place saved in two Google lists is shown once and its repeat is skipped by default.
- [ ] **Same-name branches.** Two saved places with one name but different Google links are both kept and flagged; adding an address or "Find on Apple Maps" lets both import.
- [ ] **Find on Apple Maps.** Match one place by hand. The row shows the Apple place; after import it opens on Apple Maps like any searched place.
- [ ] **Place types only.** Wines, Coffee Beans, Books and other non-place types are not offered.
- [ ] **Status.** By default every place imports as Want to Go (or the list's wish status). Ticking "I've been to the selected places" and choosing Been is the only way they import as done; no visit date appears, and visit-based badges (Explorer, Foodie, Café Hopper, Globetrotter…) don't move unless done was chosen. Collector, which counts saved items, does count them, as for any saved place.
- [ ] **Notes.** Notes are off by default. With "Bring my notes along", your Google notes appear in Notes. My Restaurants and lists with notes shown both work.
- [ ] **Links kept.** After import, a place's details show a "Google Maps" link. Importing the same Takeout again skips every place as already there, even if you renamed one in Afiyeat.
- [ ] **[corr] My Restaurants.** Importing into My Restaurants shows that links aren't kept there and that renamed places are then recognised only by name and address.
- [ ] **[corr] Hidden detail.** Hide the list's "Google Maps" detail (Customize list), then import more places. The result names the places whose links weren't kept, and the detail stays hidden with its earlier values intact. Export the list: the hidden links aren't used (places appear under "Check these").
- [ ] **Stop and retry.** Start a large import and tap Stop. The result counts are exact. Retry imports only the rest, with no duplicates and no link written twice.
- [ ] **Export a list.** Open the imported list › ••• › **Export to Google Maps**. All items are selected for review; untick one, then tap Open in Google Maps.
- [ ] **Shortlist.** "Places Google can identify" opens the **Google Maps app** (or Safari if it's not installed) showing those places; save them to a Google list with Google's own Save button. Afiyeat shows "Opened", never "Saved".
- [ ] **Over 20 places.** With 21+ places that have Google links, numbered batches appear and each opens no more than 20.
- [ ] **Places to check.** On My Restaurants (places added in Afiyeat), every place appears under "Check these in Google Maps" and each opens a Google search for its name and the address you typed. A place picked from Apple Maps is searched by name only, even if it shows an address.
- [ ] **No other lists.** A Wines or Books list has no "Export to Google Maps" in its menu and no "Open in Google Maps" in its selection bar.
- [ ] **Nothing else connected.** No Google sign-in or permission prompt appears anywhere in Afiyeat.
- [ ] **[corr] Pasted lookalikes.** Paste `https://google.com.example.org/maps/search/?api=1&query=Test` and `https://maps.app.goo.gl/<a real share id>`: both are reported as unreadable, and nothing is opened.

## Achievement celebration and geography for every preset • 1.1 corrections (build 2026122301)

Use synthetic items on a test account.

- [ ] **Nice! dismisses.** Earn one new badge tier (e.g. the fifth Read book). The celebration appears; **Nice!** closes it at once and it doesn't come back after pulling to refresh or reopening the app.
- [ ] **Several tiers at once.** Import or mark enough items done to reach two or more tiers together. One celebration says "N new badge tiers … and N more"; one **Nice!** closes all of them and nothing pops up behind it.
- [ ] **While editing.** Keep an item's editor open (add several items in a row) and earn a tier. **Nice!**, **×** and a tap outside the card all dismiss the celebration; the editor stays open with your typing intact.
- [ ] **Beer and spirit origin.** On a Beers item, More details › **Origin** opens the place selector: search "Bavaria", or scroll to Germany and open its states. On a Drinks item categorised Beer or Spirits the same Origin appears; on a Wine it is Region. A Beers list made before this build shows "Add 1 more Beers field" in Customize list.
- [ ] **No style guesses.** A beer named "Belgian Tripel" gets no origin suggestion.
- [ ] **Quick Save.** Quick Save a place into a list with a place field and tap **Choose…** on the toast: the same selector opens and the choice is saved to that item. With a suggestion, **Add** uses it and **Choose…** lets you pick another.
- [ ] **My World filters.** Tap single presets (Travel, Cuisines, Coffee, Wines, Beers, Drinks): each looks as before. **All** shows each preset's own count (never a sum), places you've been in your colour and origins in a second colour, with the legend. **Choose several…** shows any combination; origins alone stay in one colour.
- [ ] **Combined details.** In All, tap a country that you've both visited and eaten the food of: the sheet lists "Where you've been" and "Where things come from" separately.
- [ ] **Unchanged totals.** My Passport's countries visited, cuisines and coffee origins and the badges are the same before and after choosing beer origins.

## Scrolling stays on its axis • 1.1 correction (build 2026122901)

Reported 29 Dec on Explore: the horizontal filter row could be dragged down, leaving a gap under the search field and the chips clipped at the header's edge. **The issue stays open until these rows pass on a physical iPhone.** Use Light and Dark mode, and repeat the first three rows with Larger Text and with Reduce Motion on.

- [ ] **Explore chips: the reported case.** Map view in Chicago. Put a finger on the chips and drag straight down, then straight up, slowly and fast. Nothing moves: no gap opens under the search field, the chips are never clipped, and nothing bounces.
- [ ] **Explore chips: sideways.** Swipe the chips left and right, including diagonally and hard past either end. They move sideways only, stop at the ends without the screen going back, and the map does not pan.
- [ ] **Explore chips: choosing one.** Tap the last chip (scroll to it first), then **All Places**. Each selected chip slides into view sideways; the header, search field and map don't move or change height.
- [ ] **Explore list view.** Choose a preset that shows a list. The list scrolls up and down; pulling past its top or bottom doesn't drag the header, the chips or the tab bar.
- [ ] **Map gestures kept.** On the map: pan, pinch, double-tap and rotate still work, and dragging on the map never moves the chips or the page.
- [ ] **Other chip and card rows.** Repeat "drag down, drag up, swipe sideways" on: Home's rows; Afiyeat Picks (type chips and the collection rows); a list's status and category chips; Quick Add's categories; an item editor's chips and photo strip; Add Item's recent lists; My Passport › My World's preset chips. Each moves sideways only, and a vertical drag that starts on it scrolls the page or sheet behind it normally.
- [ ] **Sheets and dialogs.** In Quick Save, place details, Surprise Me, Import, bulk actions, Customize list, Google Maps export, shared list create and convert, a badge's details and the recipe dialogs: scrolling inside the sheet to its end never scrolls the screen behind it, and the sheet still swipes down to close where it did before.
- [ ] **Pages still scroll, native navigation kept.** Home, My Lists, a list, Afiyeat Picks, My Passport, Profile and sign-in scroll normally top to bottom with no sideways wobble. The edge back-swipe still goes back from a list, Picks collection and Profile, including when the swipe starts on a chip row.
- [ ] **No layout shift.** Compare with build 2026122301: the Explore header, Picks and a list's chips sit at the same height and position, and chips are no harder to tap.

## 14. Privacy and destructive checks • run last with D
- [ ] **(DB 9c + 11f + 11b)** Use an email-only test account with a personal upload and shared lists with photos uploaded by both members. Delete the test account, then check that the lists, photo objects and Auth account are gone. Keep an unrelated shared list as a control and confirm both of its members can still see its photos.
- [ ] **(Isolated Auth + Storage)** Simulate a failed list deletion and verify the surviving list keeps its photos. Simulate a Storage cleanup failure after a committed list deletion. Check the pending message, then retry and verify that Auth deletion finishes.
- [ ] **(Auth+DB 11b)** Delete an Apple-only test account — Apple confirmation, token revoked. With Apple unreachable, deletion still completes with instructions.
- [ ] Block/report a user — content hidden both ways. Report confirmation shown.
- [ ] Switch accounts on one phone — no previous account's lists, Surprise pick, Passport numbers, Picks place details or import review remain.
- [ ] Kill and relaunch during a save — nothing half-saved shows as saved.


**Decision** Record tester, build, open defects, blocked steps and PM decision. Keep device sign-off separate from upload and submission approval.
