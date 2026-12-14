# CP17 — Guest browsing (with CP17.1 corrections)

Branch `cp17/guest-browsing`, from CP16B `54b383879ed75fc69aab95d275f1a6cdaac5676e`. Nothing merged, deployed or applied.

## What people see

- **iPhone, signed out:** the app opens on **Afiyeat Picks** instead of the sign-in screen. Signed-in people still open on Explore.
- **Website:** the homepage hero has a second button, **Browse lists**, which goes to Afiyeat Picks. Nothing else on the homepage changed.
- **Guests can:**
  - browse collections an admin approved for guests, filtered by preset;
  - open a collection and its items (name and editorial note);
  - find people by username or display name (`/people`);
  - open profiles whose owners allow it, and the lists those owners chose (item names and categories only).
- **Every guest screen** has Create account and Sign in buttons, plus Report a concern, Terms and Privacy links. The sign-in screen has a **Continue browsing** button.
- **Save, Follow and Make a list like this** open a short prompt with three choices: Create account, Sign in and Continue browsing. Example prompt: "Create an account to save this to your lists." After sign-in and setup, the person comes back to the same page.
  - **After Save:** Quick Save opens again once access has been rechecked. Nothing is saved until the person confirms. If the item is gone, they're told so.
  - **After Follow:** nothing happens automatically; the person comes back to the profile.
- **Intents:**
  - Kept for 30 minutes, and only for internal paths that pass validation.
  - Cleared on Continue browsing, sign-out, an account change, arrival at the page, or expiry.
  - Referral claims, Apple/Google sign-in and email verification still use the existing return path.

## Owner and admin controls (all off by default)

| Where | Switch | Rule |
| --- | --- | --- |
| Profile → Edit | "Allow people without an account to view my public profile." | Disabled while the profile is private. The explanation shown: anyone on the internet can see the name, avatar and chosen lists, and a blocked person can't be recognised while signed out. |
| List → Customize → Who can see it | "Show to people without an account" | Only for preset lists visible on the profile, and never for official collections or shared lists. The text says notes, ratings, prices, dates, places and photos are never shown. A hint appears when the profile switch is still off. |
| Afiyeat Picks admin card | "Visible without an account" | Admin and the collection's editorial owner only. Only published collections appear to guests. |

A list is guest-visible only when the profile switch and the list switch are both on, and every other rule holds. Those rules are:

- the profile is public and has a username;
- the list is on the profile, uses a preset and is not an official collection;
- nothing is moderation-hidden.

Private profiles, follower-only content, two-person shared lists and legacy anonymous discoverable lists can never qualify.

## Backend (`db/proposals/guest_browsing.sql`)

- **Private schema `afiyeat_guest`:**
  - Not in the Data API's exposed schemas, and PUBLIC has no access.
  - Holds the two settings tables, with no grants to app roles.
  - Holds the `SECURITY DEFINER` implementations, all with `search_path = ''` and fully qualified names.
- **`public` entry points:** thin `SECURITY INVOKER` wrappers with explicit grants.
  - Signed out (anon and authenticated): `guest_collections`, `guest_collection_presets` (CP17.1), `guest_collection`, `guest_search_profiles`, `guest_profile`, `guest_list`.
  - Signed in only: `my_guest_visibility`, `set_my_guest_profile_visibility`, `set_my_guest_list_visibility`, `set_official_collection_guest_visibility`, `official_collection_guest_visibility`.
- **Field allowlists:**
  - Profiles: id, username, display name, avatar emoji and colour.
  - Lists: id, name, preset, icon, colour, count.
  - List items: name and categories.
  - Collections: title, description, preset, city, cover and item name/note.
  - Never returned: emails, notes, ratings, prices, dates, addresses, coordinates, photos, storage paths, Apple Place IDs or settings.
- **Limits:**
  - Pages default to 20 items, with a maximum of 50 and an offset cap of 10,000.
  - Search takes 2–50 characters, with wildcards escaped.
  - Eligibility is rechecked on every call, so turning a switch off takes effect on the next request.
- **Blocking:** a signed-in viewer who is blocked either way gets nothing. A signed-out visitor can't be identified, as the privacy text explains.
- **App caching:** guest queries use `['guest', …]` keys only. The existing account boundary clears the cache on any account change.
- **No Apple Maps for guests:** guest screens never call `apple-maps`, and Quick Save is not mounted for guests.

## CP17.1 corrections

- **Shared links follow the guest switches (PM decision).** `get_shared_preview` is replaced in section 7 of `guest_browsing.sql`.
  - **Signed-out list links:** open only when both owner switches are on and every guest rule holds (the real owner, a profile-visible preset list, not an official collection, nothing moderation-hidden). They return guest-safe fields only: name, icon, colour, count, item names and categories, and the owner's name and avatar. The count and items leave out hidden items and items the owner didn't add.
  - **Signed-out place links:** always ask the visitor to sign in.
  - **Unchanged:** explicitly public recipes, and every signed-in preview (blocks included).
  - **In the app:** GuestListPage no longer falls back to the old preview. Any refused list or place link shows "Sign in to see this list/place", which says nothing about whether the content exists.
- **Moderation in collections.** A moderation-hidden collection list disappears from `guest_collections`, `guest_collection` and the preset chips. Hidden items leave both the items and the counts.
- **Picks pagination.**
  - `guest_collections` now filters by preset on the server and pages 20 at a time, with "Show more".
  - The new `guest_collection_presets` reader supplies the chips, so all 14 presets appear whatever page is loaded.
  - The UI is unchanged. A test covers 70 collections across all 14 presets, on the database and in the UI.
- **Rollback is destructive.** `guest_browsing_rollback.sql` permanently deletes every owner's guest consent and every collection approval.
  - Run it only by hand, with owner approval, and never automatically.
  - It keeps signed-out list and place previews closed: nobody has consented any more, and it does not restore the old leaky preview.

## SQL application order

Run each step only with owner approval. The full sequence is in `docs/release/cp15/PRODUCTION_CHECKLIST.md`.

1. `docs/release/cp15/PREFLIGHT_READONLY.sql` (sections 1–15).
2. Steps 3a–9c as listed. These include **3b** `security_hardening_cp9.sql`, **8** `apple_maps_cache_access.sql` and **9b** `official_collections.sql`.
3. **After 9b and 9c:** `docs/release/cp17/PREFLIGHT_READONLY.sql` (section 16). Section 16a must show `official_collections = true`; if it doesn't, stop and apply 9b.
4. **9d** `db/proposals/guest_browsing.sql`.
5. `docs/release/cp17/POSTCHECK_READONLY.sql`.

The rollback, `db/proposals/guest_browsing_rollback.sql`, is destructive and run by hand only (see above).

## Test results (CP17.1)

| Check | Result |
| --- | --- |
| `tests/guestBrowsing.db.test.ts` (31 security and function tests, 6 of them new in CP17.1), on PGlite | 31/31 |
| The same tests on real PostgreSQL 16.15 (`supabase/tests/guest-browsing/run.sh`) | 31/31 |
| `tests/releaseSequence.db.test.ts` (3a–9d; exact anon-callable set) | 9/9 |
| Preflight 16 and postcheck on real Postgres 16, before and after applying | expected values, including P6 `get_shared_preview` |
| `tests/guestFlows.test.tsx` (3 new in CP17.1) | 25/25 |
| Full suite | 84 files, 1,380 tests pass |
| `npm run typecheck` | clean |
| `npm run lint` | 0 errors |
| `npm run build` (production) | passes; no demo code in the bundle |
| `npm run build:demo` | passes |
| **HTTP layer (PostgREST/GoTrue)** | **not run**: no local Supabase stack can be started here because container registries are blocked. The script is ready (see below). |

New CP17.1 database cases:

- signed-out previews need both switches;
- previews return exact key sets and no private values;
- lists that are private, anonymous, legacy, another owner's, moderated, an official collection, or a guessed ID return nothing;
- revocation takes effect on the next request;
- places need sign-in, and public recipes stay open;
- signed-in previews are unchanged, including blocks;
- moderation hides collections and their counts;
- 70 collections page correctly across all 14 presets;
- after rollback, previews stay closed.

## How to run the HTTP-layer check (release gate)

Run this on a developer machine with Docker and the Supabase CLI. It uses a local stack only, never production or a hosted project:

```
supabase start
eval "$(supabase status -o env)"
SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_DB_URL="$DB_URL" node supabase/tests/guest-browsing/http-verify.mjs
supabase stop --no-backup
```

The script refuses any address that isn't on the same machine. It applies proposals 3a–9d, creates three throwaway users, and checks the following over HTTP:

- the private schema is not served;
- helpers can't be called;
- the defaults are closed;
- signed-out and wrong-user writes are refused;
- guest field allowlists hold;
- shared-link previews follow the switches;
- searches are bounded;
- blocks are respected;
- switching something off takes effect immediately.

It deletes the users it created, and exits 0 only if every check passes.

## Blockers and limits

- **Release blocker: the HTTP-layer security check has not run.** The SQL-level role tests passed on PGlite and real Postgres 16. Before 9d goes to production, run `http-verify.mjs` on a local stack, and confirm that preflight 16c doesn't list `afiyeat_guest`.
- **Shared links that worked before 9d stop working signed out** until the owner turns on both switches (PM decision). Place links always need sign-in.
- **Until 9b and 9d are applied,** guests see "not available yet", and signed-out shared list and place links ask people to sign in. On the server, the old preview still answers until 9d replaces it.
- **Collection approval** is limited to the collection's editorial owner (an admin).
- **Not tested:** real iPhone, native build, TestFlight.
- **Pre-existing:** the Quick Save "Change" link has a small tap target (about 50×20 pt). Not in scope.
