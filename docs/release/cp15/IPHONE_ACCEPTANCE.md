# Afiyeat 1.1 — consolidated iPhone acceptance (CP1–CP14, CP15 final RC, CP15.1)

**One installation, one pass.** Build: `~/AfiyeatTrial/cp15.1-safety-rc-<commit>` (version 1.1, build **2026121001**),
prepared by `scripts/release/prepare-rc.sh <commit>`. It uses the **production backend** and installs over the
Afiyeat app already on the phone (same bundle id `com.afiyeat.app`); your data stays on the server.

**CP15.1:** Prepare build **2026121001** only after PM review. Sections 3b and 10 cover the shared-list and editor checks.

**Nothing here has been performed yet. Don't mark a line passed until it has actually been done on the phone.**
Demo-mode screenshots are not evidence for real sign-in, Apple Maps, photo uploads or push.

Each test is tagged with what it needs:
- **[Now]** works with the existing production backend and this build.
- **[DB]** needs the approved database / Edge Function steps (`PRODUCTION_CHECKLIST.md` 3–11).
- **[Auth]** needs Apple and Google sign-in configured (checklist 13).
- **[Push/TF]** needs the controlled push test (checklist 14) or a distribution-signed TestFlight build.

Write ✅, ❌ (what happened) or "skipped" next to each line. Use **dedicated test accounts** for anything
destructive (account deletion, sign-in method changes). The PM/owner may add revisions as testing goes.

---

## 1. Installation and existing-account continuity (do first)
- [Now] Install from Xcode: the app opens, named "Afiyeat", and you're still signed in to your existing account.
- [Now] Your restaurants, lists (Lists V2 and legacy), photos, notes, ratings, visit dates, followers, Passport stamps, recipes and achievements are all still there.
- [Now] Sign out, sign back in with email and password; Forgot password sends a code.
- [Now] Turn the phone to airplane mode, open the app: it shows an error/retry, not empty lists. Back online: data returns.

## 2. Navigation and Explore (CP1, CP3)
- [Now] Tabs: Explore, Lists, Activity, Profile; Explore is the landing screen. No events rail, Events chip or "Search events" row (CP1).
- [Now] Explore opens on the map; chips work; "Search this area" works after moving the map; Afiyeat ratings show on community places.
- [Now] **Real MapKit search (mandatory):** search "coffee" and a place name near you — real Apple results appear on the real map.
- [Now] Map ↔ list: list rows show names (no Apple addresses); tapping opens the place on the map.
- [Now] An iPhone list preset (e.g. Movies): your items, community lists; if Afiyeat Picks exist above, the empty message says "Nothing else to explore yet".
- [Now] At the bottom of long screens, content scrolls clear of the tab bar and the home-indicator safe area (Explore list, Lists, My Passport, Profile).

## 3. Lists, presets and item management (CP2, CP5, CP9)
- [Now] New List shows the 14 presets. Create one from several presets, toggling chips: each is created with exactly what was left on; "at least one status" enforced.
- [Now] Customize a list (fields, statuses, categories); existing custom and legacy lists open and edit normally.
- [Now] Owner-only details (e.g. Roaster, Cuisine) show only to you; another account viewing a shared list doesn't see them.
- [DB 3a] Hide a field on a list, edit an item, show the field again: the old value is still there (hidden notes preserved).
- [Now] Mark a My Restaurants place Been There with a visit date; edit it: the date stays.
- [Now] Change an item's status, delete it, Undo: it comes back with its details.

## 4. Apple Maps, search and Quick Save (CP3, CP4, CP15)
- [Now] Search tab → places: names only plus "Results from Apple Maps"; tap → save sheet.
- [Now] Add place pickers show name and address (to tell branches apart) with "Results from Apple Maps".
- [Now] Quick Save from a map pin, a list row and a search result: one tap saves to the suggested list as a wish ("Want to …"), never as done; Saved marker appears; Undo removes only that item.
- [Now] Saving the same place twice says it's already there; two branches of a chain (different places) both save.
- [DB 8+11e] Open a saved Apple-only place in a list: address appears **with** a compact Apple map. List cards show only addresses you typed.
- [Now] Signed-out shared link in Safari: the preview shows (possibly without an Apple address).

## 5. Photos and data preservation (CP9)
- [Now] Add photos to an item up to the five-photo picker limit; an item that already has more than five keeps all of them.
- [Now] Turn airplane mode on mid-upload: the failure is reported and retry works; nothing already saved is lost.

## 6. Achievements and My Passport (CP6, CP13)
- [Now] Achievements show progress matching your history; earning one shows a celebration once.
- [Now] Switch to another account and back: no celebration replays, and each account sees only its own progress.
- [Now] Profile → My Passport (above Achievements) shows a preview; "Invite friends" (the referral Afiyeat Passport) is a separate card and still opens `/passport`.
- [Now] My Passport: items saved, experiences completed, list types explored, countries visited; breakdown bars open the right lists; drinks/wines/beers/bars marked * and not in totals.
- [Now] Change an item to done, then Undo: numbers update both ways.
- [Now] A list status called "Seen" or "Went" counts as done in Achievements and My Passport (CP15 shared vocabulary); "Seen it" or "Loved it" does not.

## 7. Apple Notes import (CP12, CP15)
- [Now] Lists → New list → Import a list: paste a Notes list (with a title line, checkboxes, an indented line and a very long line). Review: title suggested as the list name, with "Import it as an item too"; indented/long lines kept for review and saying why; nothing saved yet.
- [Now] Import into a new list, then the same paste into the same list again: second time, items are "already there".
- [Now] Ticked items go to the done status only after you confirm the mapping; no visit/completion dates are invented.
- [Now] During a long import tap Stop: the result says what was imported, what wasn't attempted, and that nothing was removed.
- [Now] Turn airplane mode on mid-import, then retry: the result distinguishes imported / already there / failed; no duplicates appear.

## 8. Surprise Me (CP14, CP15)
- [Now] Lists → Surprise me: only types and lists with wishlist items appear; Anything never picks a drink, wine, beer or bar; choosing Wines does.
- [Now] A thing saved in both a Bars list and a Restaurants list can still come up under Anything (from the Restaurants list).
- [Now] Surprise me again never repeats the previous pick (with 2+ choices); one choice says it's the only one.
- [Now] View item opens the item in its list (preset list, legacy list, My Restaurants) on its own status; nothing duplicated or marked done.
- [Now] Mark the picked item done or delete it, reopen Surprise me: it's no longer offered.
- [Now] Settings → Accessibility → Motion → Reduce Motion on: no shuffle.
- [Now] From a list's … menu → Surprise me: only that list.

## 9. Official Afiyeat Picks (CP11, CP15)
- [DB 9b] With nothing published: no Picks anywhere, nothing broken.
- [DB 9b + 5b] As the owner admin, on one of your lists: Make official (it becomes private), Publish (needs items). Another account sees it; a second admin account does **not** see your drafts.
- [DB 9b] Try to change that list's visibility: you're told it stays private until the designation is removed.
- [DB 9b] Save an item from a Pick: it lands as a wish, never as done. Offline, the item says details and saving need a connection.
- [DB 9b] Your own Achievements / My Passport don't count your editorial list.
- Don't publish test or demo content to real users.

## 3b. Compact add/edit editors (CP15.1)
- [Now] Add place (My Restaurants), Edit place, Universal Add (+), add/edit on a preset list (e.g. Books), add/edit on a shared list: each fits on one screen on your iPhone with the keyboard closed; Cancel and Save stay at the top.
- [Now] Name field searches Apple Maps; picking a result fills name and location. Location, Notes, Photos, Details and Cuisine rows open their own page; Back keeps what you typed.
- [Now] Status is one tap (segments); categories are chips; price and rating sit side by side. Tap the chosen price again or the rating value to clear it.
- [Now] Open the keyboard in Name and in Notes: the field stays visible above it and Save is still reachable. Repeat with Settings → Accessibility → Larger Text at a large size: the body scrolls, Save stays put.
- [Now] Change something, tap Cancel: "Discard changes?" appears; Keep editing keeps it. Cancel with no changes closes at once.
- [Now] Turn on airplane mode, save: an error in the editor with Try again, nothing lost; turn it off, Try again saves once.
- [Now] An item with more than 5 photos (if any): all still show; adding is blocked until below 5.

## 10. Friends, shared lists and referrals
- [Now] Follow/unfollow, private-profile requests, Activity feed.
- [Now] Two-person shared lists: open, add, mark visited, both people see it.
- [Now] Shared list screen (CP15.1): same look as your own lists — status tabs with counts, search, sort, List/Cards/Map, quick add bar. An existing shared list shows all its To Go and Been There items; Been There items keep their visit dates.
- [Now, before 9c] Customize on a shared list offers only the name and explains the rest needs an update. Older shared lists keep working on the website and on the old app.
- [DB 9c] Customize a shared list: icon, fields, rename "Been There" to "Loved it", add and reorder a status, add categories. On the **other person's phone** the same changes appear. Renaming keeps every item where it was; a status that is the last "done" one can't be deleted; deleting another status asks and moves its items.
- [DB 9c] Filter by a category and by "No category"; search; sort by rating.
- [DB 9c] Hide Notes, Price, Rating, Location and Photos. Edit the same item from the older app. Turn each field back on and check that the original values return.
- [DB 9c + 11f] Both members add photos at the same time with four already attached. Only one new photo attaches. Delete a photo, item and list in turn. Confirm each committed deletion queues its files and cleanup finishes.
- [DB 9c + 11f] Check third-account, blocked and moderation-hidden access. New signatures are denied. A previously issued bearer URL can still work until it expires. Check expiry after 60 seconds and switch accounts while a signature request is pending.
- [DB 9c] Universal Add (+) into the shared list shows its statuses and categories; Quick Save from Explore into it lands in its first "want to" status, "Added by You".
- [DB 9c] Convert a personal list with a completed status first, a wishlist status last and one custom status. Choose a meaning for the custom status and check the categories and the original dates, including null. Interrupt the response and retry. Verify the same shared list opens and the personal list stays unchanged.
- [DB 9c] Convert with and without opt-in notes and photos. Interrupt a photo transfer, then retry. Check that only the chosen notes and photos are shared and that the same photo appears once.
- [DB 9c] Edit a completed item with no visit date, including from an older client. Rename, reorder and move between completed statuses. The date stays blank. Move an undated wishlist item to done and confirm that only this explicit transition stamps it.
- [DB 9c] Both members open the same editor. Save changes in different fields, then try changing the same field from both devices. Independent edits should survive; a conflict should keep the second editor’s unsaved input.
- [Now] Invite link and referral stamps; another profile shows a referral count, not your stamp records [DB 9].
- [Now] Recipes: open, save, scan a recipe photo.

## 11. Feedback (CP7)
- [DB 5a] Profile → Shape Afiyeat: send an idea, a list-type request and a bug; each sends once (double-tap safe).
- [DB 5a+5b] As the owner admin, read them; an ordinary account can't read any (including its own — insert-only by design).

## 12. Notification consent and delivery (CP8)
- [Now] Fresh install: the native permission dialog appears once on first launch.
- [DB 6a] Profile → Notifications: explicit engagement consent off by default; individual switches and the global push switch save.
- [Push/TF] Controlled test only (checklist 14): one test account, exactly one device: social push arrives and opens the right screen; targeted daily test arrives; switch off → nothing; sign out → nothing; other account signed in → nothing for the first.
- [Push/TF] TestFlight build: push uses production APNs.
- Not in this release: the daily 7 AM / 8 AM / 5 PM schedules (stay off) and the deferred Snapchat-style reminder.

## 13. Apple and Google sign-in (CP10, CP15)
- [Now] Before configuration: email only, no Apple/Google buttons.
- [Auth] "Sign in with Apple" and "Continue with Google" appear; never Google without Apple; nothing cut off at small widths.
- [Auth] New Apple account (also with Hide My Email): setup and Terms first; no push registration, timezone sync or invite claim before setup.
- [Auth] Google new account; cancel halfway returns to Sign In without an error.
- [Auth] Existing email account → Sign-in methods → connect Apple and Google: same account, all data kept; sign in with Apple later → same account.
- [Auth] Accidental empty second account: "Already have an Afiyeat account?" discards it safely.
- [Auth+DB 11c] Settings → Sign in with Apple → Afiyeat → Stop Using: the app signs out within about the token lifetime (up to an hour — tokens aren't revoked instantly); email sign-in still works.

## 14. Privacy, account deletion and error recovery (dedicated test accounts)
- [DB 9c + 11f + 11b] Use an email-only test account with a personal upload and shared lists with photos uploaded by both members. Delete the test account, then check that the lists, photo objects and Auth account are gone. Keep an unrelated shared list as a control and confirm both of its members can still see its photos.
- [Isolated Auth + Storage] Simulate a failed list deletion and verify the surviving list keeps its photos. Simulate a Storage cleanup failure after a committed list deletion. Check the pending message, then retry and verify that Auth deletion finishes.
- [Auth+DB 11b] Delete an Apple-only test account: Apple confirmation, token revoked; with Apple unreachable, deletion still completes with instructions.
- [Now] Block/report a user: content hidden both ways; report confirmation shown.
- [Now] Switch accounts on one phone: no previous account's lists, Surprise pick, Passport numbers, Picks place details or import review remain.
- [Now] Kill and relaunch during a save: nothing half-saved shows as saved.

---

**Recording:** keep this file with results filled in under `~/AfiyeatTrial/cp15.1-safety-rc-<commit>/ACCEPTANCE-RESULTS.md`.
Physical acceptance is complete only when every non-skipped line is ✅ on a real iPhone.
