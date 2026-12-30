# App Review: demo accounts and notes

Apple's reviewer needs to sign in and try everything, including reporting and blocking. Prepare this **before** submitting, because a reviewer who can't sign in rejects the build straight away (guideline 2.1).

---

## 1. Create two demo accounts

Use two email addresses you control and won't use for anything else, e.g. `review1@afiyeat.com` and `review2@afiyeat.com`. Add both as aliases in IONOS → Email Forward (like support@), so their sign-up codes reach your Gmail.

Sign up each one **in the app**, the normal way, with the email code.

**Account 1: the one the reviewer signs in with**
- Username: `afiyeat_review`, display name "Review Demo", profile **public**
- Add 6–8 real restaurants through search, some To Go and some Been There, with ratings, short notes and one or two photos (dishes, not people)
- Create two or three types (e.g. Brunch, Date night) and assign them
- Create two lists from presets (e.g. Coffee Shops with a few places, Books with a few titles)
- Add one recipe: type one in, and scan one if you like
- Follow Account 2

**Account 2: something to report and block**
- Username: `afiyeat_review_friend`, profile **public**
- Add 3–4 restaurants and one public recipe
- Follow Account 1 back, and create a shared list between the two accounts with a couple of places

- For Surprise Me and My Passport to show something: mark a few of Account 1's places Been There and leave a few To Go.

Then sign in once as Account 1 on a clean install, to check everything shows.

If Afiyeat Picks collections are published by submission time, add one sentence to the notes ("Explore and Lists > Discover show Afiyeat Picks, collections chosen by the Afiyeat team"); otherwise say nothing about them.

Use a long, unique password for each. Enter them only in App Store Connect (below), never in this repo or in chat.

---

## 2. App Store Connect → App Review Information

| Field | Value |
|---|---|
| Sign-in required | Yes |
| User name | Account 1's email |
| Password | Account 1's password |
| Contact first/last name | Your name |
| Contact phone | Your phone, with country code |
| Contact email | support@afiyeat.com (forwards to you) |
| Attachment | Not needed |

### Notes (paste; 4000 characters max)

Updated for version 1.1 (CP15 final release candidate, build 2026120902). Check each line against the build you submit: the
SIGN-IN paragraph assumes Apple and Google sign-in are switched on in production; if they aren't, delete
that paragraph (the buttons don't appear then).

```
Thank you for reviewing Afiyeat.

SIGN IN
Use the demo account above: "Sign In", then email and password. Sign in with Apple and Continue with Google are also offered on the Sign In and Sign Up screens (Sign in with Apple uses the system sheet). A new Apple or Google account first chooses a username and accepts the Terms; nothing else happens before that. Existing accounts can connect Apple or Google in Profile > Sign-in methods.

WHAT THE APP DOES
Afiyeat lets people save restaurants and other places they want to try or have been to, see them on an Apple map, keep lists (coffee shops, books, movies, travel and more), save recipes, and share with friends.
- Explore tab: an Apple map of places, with Afiyeat ratings from the community; a list view; quick save to any list.
- Lists tab: My Restaurants (To Go / Been There, map, ratings, cuisine) and lists created from presets, shared lists and lists by other people.
- Activity tab: follow requests, new followers and shared-list updates.
- Profile tab: profile, notifications, sign-in methods, My Passport (personal statistics), achievements, invite-friends Passport, "Shape Afiyeat" feedback, support and account deletion.
- Lists > Surprise me: picks something the user saved and still wants to do. Lists > New list > Import a list: paste or open an Apple Notes export; the text is read on the phone and nothing is saved until the user reviews and confirms.

USER-GENERATED CONTENT SAFETY (Guideline 1.2)
- Terms: creating an account requires agreeing to the Terms of Service, which state zero tolerance for objectionable content and abusive users.
- Filtering: names, notes, lists and comments are checked for slurs and spam before saving.
- Reporting: open another user's profile, list or recipe, tap "...", then Report. The demo account follows "afiyeat_review_friend" for trying this.
- Blocking: same "..." menu, then Block. Blocked users' content disappears both ways; manage in Profile > Blocked accounts.
- Every report notifies the developer and enters a moderation queue; content reported by several people is hidden until reviewed. We act on reports within 24 hours.
- Contact: Profile > Help & Support, or https://afiyeat.com/support (support@afiyeat.com).

ACCOUNT DELETION (Guideline 5.1.1(v))
Profile > Danger Zone > Delete Account. This permanently deletes the account and its data. For accounts that use Sign in with Apple, the app asks Apple to confirm and revokes the Apple tokens before deleting; if that can't be done, deletion still completes and the app explains how to stop using Apple ID with Afiyeat in Settings.

NOTIFICATIONS
On first launch the app asks once for notification permission. Follows, shared lists and similar social updates are sent only to accounts that allowed notifications. Daily suggestions are off by default and only sent to people who turn them on in Profile > Notifications.

PERMISSIONS
Location is requested only when the user taps "Near me" or the location button on a map; the app works fully without it. Camera and photos are requested only when adding a photo or scanning a recipe.

AI (Guideline 5.1.2(i))
Recipe scanning sends the chosen photo to Google's Gemini model (through our AI provider) to read the recipe text. Before the first scan the app explains this and asks permission, with an option to type the recipe instead. Photos sent for scanning are not stored.

MAPS
Maps, place search and place details use Apple Maps (MapKit JS and the Apple Maps Server API). Place details are looked up when needed and shown with an Apple map.

NOT IN THIS VERSION
- No in-app purchases, subscriptions or ads. No tracking.
- Links to afiyeat.com for places, lists, profiles and invites open in the app when it is installed (Universal Links).

Thank you!
```

---

## 3. If App Review comes back with questions

- **Reply in App Store Connect → Resolution Center,** briefly and politely. Most first-time issues are clarifications, not real rejections.
- **"Couldn't sign in":** check the demo password still works on a fresh install, then reply with confirmation.
- **"Minimum functionality" (4.2):** reply pointing to the native features: Apple Maps, camera recipe scanning, Universal Links, haptics and native share sheets. Ask for specifics.
- **For any rejection,** send me the exact text and we'll address it together.
