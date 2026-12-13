# CP17 — Guest browsing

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
  - Signed out (anon and authenticated): `guest_collections`, `guest_collection`, `guest_search_profiles`, `guest_profile`, `guest_list`.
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

## SQL application order

Run each step only with owner approval. The full sequence is in `docs/release/cp15/PRODUCTION_CHECKLIST.md`.

1. `docs/release/cp15/PREFLIGHT_READONLY.sql`, then `docs/release/cp17/PREFLIGHT_READONLY.sql` (section 16).
2. Steps 3a–9c as already listed. Guest browsing needs **3b** `security_hardening_cp9.sql`, **8** `apple_maps_cache_access.sql` and **9b** `official_collections.sql`.
3. **9d** `db/proposals/guest_browsing.sql`.
4. `docs/release/cp17/POSTCHECK_READONLY.sql`.
5. Rollback, if needed: `db/proposals/guest_browsing_rollback.sql`. It removes only CP17 objects, and is safe at any time.

## Test results

| Check | Result |
| --- | --- |
| `tests/guestBrowsing.db.test.ts` (25 security and function tests), on PGlite | 25/25 |
| The same file on real PostgreSQL 16.15 (`supabase/tests/guest-browsing/run.sh`) | 25/25 |
| `tests/releaseSequence.db.test.ts` (3a–9d, each twice; exact anon-callable set) | 9/9 |
| Preflight 16 and postcheck run on real Postgres 16 before and after applying | expected values |
| `tests/guestFlows.test.tsx` (landing, prompt, return, resume, intents, settings) | 22/22 |
| Full suite | 84 files, 1,371 tests pass |
| `npm run typecheck` | clean |
| `npm run lint` | 0 errors (20 warnings, all `react-refresh`; 2 of them in new files) |
| `npm run build` (production) | passes; no demo code in the bundle |
| `npm run build:demo` | passes |
| Representative screenshots | 11 phone-light scenes plus 4 small-dark scenes: no overflow, clipping or external requests; the only small target is noted below |

The database tests cover:

- defaults are off;
- each switch, on its own, is not enough;
- exact field sets;
- guessed and mismatched IDs;
- private, follower-only, shared and anonymous lists, and official lists;
- moderation;
- blocks in both directions;
- the 20/50 caps and offset;
- wildcard search;
- revocation on the next request;
- admin-only approval;
- direct signed-out table access still denied;
- function security properties;
- rollback and re-apply.

## Blockers and limits

- **Security gate: partly blocked.** The SQL-level checks passed with real role switching (anon, authenticated) on PGlite and real Postgres 16. **The HTTP layer through PostgREST/Supabase was not tested**: no isolated Supabase or PostgREST instance was available in this environment. Before the step goes live, run 16c and the anon calls through the real API on a non-production project.
- **Production needs 9b first.** Until both `official_collections.sql` and this file are applied, guests see "not available yet" and the owner switches stay hidden.
- **Pre-existing finding:** `get_shared_preview` already lets signed-out visitors open link previews of profile lists of public profiles. CP17 leaves it unchanged; PM decision needed.
- **Collection approval** is limited to the collection's editorial owner (an admin), consistent with the CP15 draft rules.
- **Not tested:** real iPhone, native build, TestFlight.
- **Pre-existing small target:** the Quick Save "Change" link (about 50×20 pt) appears in the after-sign-in screenshot. It is not in CP17 scope.
