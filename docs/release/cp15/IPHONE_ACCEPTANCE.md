# Afiyeat 1.1 RC: consolidated iPhone acceptance checklist

This is one installation of the release candidate (`~/AfiyeatTrial/cp15-rc-<commit>`, version 1.1, build
2026120901). It runs on the **production backend**, so use your own account and the test accounts only.

Each line says when it can be tested:
- **A**: now, on the locally installed build
- **B**: after the approved backend steps (`PRODUCTION_CHECKLIST.md` 3–11)
- **C**: after Apple and Google sign-in are configured (checklist 13)
- **D**: needs a distribution-signed TestFlight build (production APNs, Apple's review sandbox)

Write a result next to each line: ✅, ❌ (what happened) or "skipped".

## Launch and existing account (do this first)
- **A:** The app opens and you're still signed in to your existing email account. Your account, restaurants, lists, photos, notes, ratings, followers, Passport and achievements are all still there.
- **A:** Sign out, then sign back in with email and password. Forgot password still sends a code.
- **A:** Legacy lists (made before Lists V2), shared lists, friends, recipes and invite links all open and work.

## CP1: Ticketmaster removed
- **A:** No events rail, no Events chip, and no "Search events" row in Search.
- **A:** Existing concert or event lists keep their items.

## CP2 and CP5: preset-only list creation, all 14 presets
- **A:** New List shows presets only. Create one list from each of the 14 presets and toggle a few chips: the list is created with exactly what was left on.
- **A:** "At least one status" is enforced.

## CP3: map-first Explore
- **A:** Explore opens on the map and centres on your location (if you allowed it), your saves, or the community.
- **A:** Category chips work. "Search this area" works. Afiyeat ratings show on community places.
- **A:** Switch between map and list: the list rows show names and categories but no address; tapping a row opens it on the map.
- **A:** At 320-wide (an iPhone SE, if you have one) the map, chips and sheets fit.
- **B:** Places saved by Apple ID only get their pins on demand (after the new `apple-maps` and step 8).

## CP4: universal quick save
- **A:** From Explore (map pin, list row, search result) save to any list. The save shows straight away as a Saved pin.

## CP6: achievements and badges
- **A:** Achievements show progress that matches your history. Earning one (for example, adding a restaurant) updates it.

## CP7: Shape Afiyeat feedback
- **B:** Send an idea, a list-type request and a bug report. Each sends once, and you can see your own.
- **B:** As admin (step 5b) you can read all of them; another account can't.

## CP8: notifications
- **A:** On first launch on a fresh install, the system notification question appears once.
- **A:** Profile > Notifications shows the switches.
- **B:** Turning a daily push on and off saves; existing accounts start with it off.
- **B, D:** The controlled push test only (checklist 14): one account, exactly one device. Social push arrives and tapping it opens the right screen. After sign-out, nothing arrives. After switching accounts, nothing for the old account arrives.
- **Not in this release:** daily schedules (they stay off).

## CP9: data integrity, photos, security and cuisine
- **A:** An item with five photos keeps all five, and adding photos works. The visit date saves.
- **A:** Hiding a field on a list (for example, Location), then editing an item and showing the field again: the old value is still there. This **needs B (3a) before older app versions are used.**
- **B:** Cuisine on My Restaurants saves and shows only to you.
- **B:** Blocking someone hides their content both ways. Reporting works.

## CP10 and CP15: Apple and Google sign-in
- **A:** With providers not yet configured: Sign In and Sign Up show email only, with no Apple or Google buttons.
- **C:** Sign In and Sign Up show "Sign in with Apple" and "Continue with Google". At 320 nothing is cut off.
- **C:** Apple (native sheet), new account: setup, then Terms. Before setup, check that no push registration, timezone sync or invite claim happens (Profile > Notifications shows nothing registered).
- **C:** Apple with **Hide My Email**: same as above. The relay address shows in full in Sign-in methods.
- **C:** Google (secure browser), new account: same as above. Cancel partway: you're back on Sign In with no error.
- **C:** Existing email account > Profile > Sign-in methods > Connect Apple, then Connect Google. It's the same account and all data stays. Sign out, then sign in with Apple: it's the same account.
- **C:** Apple sign-in that created an empty second account: "Already have an Afiyeat account?" discards it safely, then connect Apple from the email account.
- **C:** Turn a provider off in Lovable while the app is open: tapping its button gives "isn't available right now" and nothing opens.
- **C:** Settings > Apple Account > Sign in with Apple > Afiyeat > Stop Using. Within a minute or so the app is signed out (the access token can last up to its expiry). The account and data remain, and email sign-in still works.
- **C:** Delete an Apple-only test account: Apple asks to confirm, then the account is deleted. Repeat while offline from Apple (for example, cancel the confirmation): deletion still completes with the "stop using Apple ID" instructions.
- **C:** Delete an email-only test account: same as before CP10.

## Apple Maps (CP15 zero cache)
- **A:** Open a saved place in a list: the address appears with a small Apple map, and list cards show no Apple addresses.
- **A:** Open a public restaurant page: it has a compact map.
- **A:** Signed-out shared link (open it in Safari while signed out): the preview shows, possibly without an address.
- **B:** After the new `apple-maps`: everything above still works with `APPLE_PLACE_CACHE_HOURS` unset.

## Distribution build only (D)
- **D:** TestFlight install: push uses production APNs (`APNS_ENV=production`).
- **D:** Universal links (afiyeat.com/…) open the app.
- **D:** Sign in with Apple works with the distribution entitlement.
