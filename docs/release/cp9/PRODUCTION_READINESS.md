# Afiyeat - production readiness (CP1-CP9, consolidated)

> **Superseded by `docs/release/cp10/PRODUCTION_OPERATIONS.md`.** Kept for history.

Supersedes `docs/release/cp8/PRODUCTION_OPERATIONS.md`. **Nothing here has been run.** Every row needs the
owner's explicit approval at the time it is done. "Applied?" is from the repository record (main's Drizzle
journal); production itself has not been read - step P0 confirms it.

**Order:** P0 → B1 → the database rows (each with its precheck and postcheck) → E1 → S1 → A1-A3 → push test T1
→ app build → release. Keep S2 (the daily schedule) off until separately authorized.

## Before anything: read-only checks and backup
| # | Operation | Why | Applied? | Affects users? | When | Approval |
|---|---|---|---|---|---|---|
| P0 | Run `docs/release/cp9/PREFLIGHT_READONLY.sql` (read-only, rolled back) and send the results | Confirms migration history, jobs, policies, grants, roles, buckets, secret names; no production access from here | - | No | First | Yes (approved in CP9 brief; owner runs it) |
| B1 | Full database backup (pg_dump custom format) and note storage object counts per bucket | Rollback point for every change below | - | No | Right before the first write | Yes |

## Database (all additive; none rewrites existing rows)
| # | Operation | Why | Applied? | Affects existing users? | When | Approval |
|---|---|---|---|---|---|---|
| H1 | Migration history: nothing to apply. Lists V2 migrations 0006-0011 are already applied (Drizzle journal on main); CP9 records 0011 as `supabase/migrations/20261122120000_lists_v2_owner_fields.sql` too. **Do not re-run any of them.** | Repository and production history agree | Yes (0006-0011) | - | - | Confirm with P0 §1 |
| D1 | `db/proposals/security_hardening_cp9.sql` | Confirmed: statuses/categories on others' lists; passport stamps readable signed out; block lookups about other people | No | Only blocks the abuses; owners, followers, partners, moderators unchanged (tested for 8 viewer types) | Before the iPhone test | Yes |
| D1c | `security_conditional_restaurants_signed_out.sql` - **only if** P0 §4 shows signed-out restaurant reads succeed | Not reproducible in the repository schema | No | No | With D1 if needed | Yes |
| D2 | `db/proposals/keep_hidden_item_values.sql` | Older app versions (incl. today's web app) erase hidden Notes/rating/price/location on edit; P0 §4f shows how many values are at risk | No | Protects data; visible fields still clear | **Before the new app ships** (old clients stay in use after release) | Yes |
| D3 | `db/proposals/my_restaurants_cuisine.sql` | My Restaurants Cuisine for Around the World | No | New owner-only table; no existing table changed | Before the iPhone test | Yes |
| D4 | `db/proposals/private_feedback.sql` (CP7) | Shape Afiyeat storage and admin report | No | New table | Before the iPhone test | **Yes - not yet authorized** |
| D5 | Owner admin role: `insert into public.user_roles (user_id, role) values ('<owner uuid>', 'admin');` | Weekly feedback report | No | Owner only | With D4 | **Yes - not yet authorized** |
| D6 | `db/proposals/daily_notifications.sql` **without its final scheduler section** (tables, consent, account switch, `release_device_token`, senders) | Consent storage the app's Profile switches need; nothing sends | No | No pushes start. Existing accounts start opted out of daily pushes. | Before the iPhone test | Yes |

Each proposal has a rollback file next to it, and an isolated test in `tests/` (`*.db.test.ts`).

## Edge Functions
| # | Operation | Why | Applied? | Affects users? | When | Approval |
|---|---|---|---|---|---|---|
| E1 | Deploy `send-push` (CP8+CP9) | Consent and account switch enforced for every caller; legacy/unknown engagement types refused; admin sends need a consent; APNs environment fallback (no valid token deleted for a sandbox/production mismatch); tokens redacted in logs | No (production runs the old version) | Social pushes keep working; legacy engagement pushes stop even if their jobs still run | After D6 | Yes |
| E2 | Delete the `search-events` function (Ticketmaster, removed from the app in CP1) | Unused, holds a third-party key | No | No | Any time after the new app ships | Yes |

## Scheduler
| # | Operation | Why | Applied? | Affects users? | When | Approval |
|---|---|---|---|---|---|---|
| S1 | Unschedule only the legacy engagement jobs P0 §2 shows: `good-morning-treat`, `daily-prompt`, `weekly-suggestions`, `weekly-digest`, `inactivity-reminders` | They push without consent (E1 also blocks them) | No | Those pushes stop | After E1 | Yes |
| S2 | Schedule `good-morning-fun-fact`, `morning-explore`, `evening-explore` (`*/15 * * * *`, the proposal's last section) | Daily ideas | No | Only opted-in accounts | **Keep off** until separately authorized | Yes (separate) |

## Secrets and APNs
| # | Operation | When | Approval |
|---|---|---|---|
| A1 | Confirm by **name** only: Edge secrets `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_ENV`, `INTERNAL_PUSH_SECRET`, `ADMIN_PUSH_SECRET`, `APPLE_MAPS_KEY_ID`, `APPLE_MAPS_PRIVATE_KEY`; `private.secrets.internal_push_secret` (P0 §8) | Before E1 | Yes |
| A2 | `APNS_ENV=production`. **Correction to CP8:** Xcode development builds use the **sandbox** APNs environment; **TestFlight and App Store builds use production**. With CP9's fallback a mismatch no longer deletes valid tokens, so switching is safe for existing users. | With E1 | Yes |
| A3 | Verify the signed build: in the archive, `codesign -d --entitlements :- Afiyeat.app` shows `aps-environment = production` (the repo's `App.entitlements` says `development`, which Xcode replaces from the distribution profile) | At archive time | - |
| A4 | Delete secret `TICKETMASTER_API_KEY` | With E2 | Yes |

## Controlled push test (T1)
Only to an explicitly authorized test account on one authorized device:
1. Install the TestFlight build on the test iPhone, sign in as the test account, Allow notifications.
2. P0 §7 shows one more device for that account (count only).
3. In the SQL editor: `select public.notify_user('<test account uuid>', 'Test', 'Test push', '{"type":"follow_request"}')` (a **social** type, so it passes consent), never `broadcast`.
4. Check it arrives, tapping opens the right screen; sign out → send again → nothing arrives; sign in as a second test account on the same phone → nothing of the first account arrives.
5. ~~Daily pushes via `send_morning_explore(now())`~~ **Withdrawn in CP10:** that function is the global sender - it reaches every eligible account whose local hour matches, so it is never a single-device test. Use the targeted procedure in `docs/release/cp10/PRODUCTION_OPERATIONS.md` (T1 step 5).
Never use the admin broadcast; never target other accounts.

## Release order and app
1. D2 must be live before the new app is released (old clients keep running).
2. The app's new screens degrade safely when D3/D4/D6 aren't applied (fields hidden, "not available" states).
3. App Store Connect privacy answers: add Identifiers → Device ID and User Content → Customer Support (`docs/APP_PRIVACY_LABELS.md`).

## Rollback
Each `db/proposals/*_rollback.sql` restores the previous state (D3/D4 rollbacks delete what those tables hold - back up first). E1: redeploy the previous function version. S1/S2: `cron.schedule` / `cron.unschedule` (commands in the CP8 proposal). Verify after every step with the matching postcheck (re-run P0).
