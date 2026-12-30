# Afiyeat production operations (CP1–CP10, consolidated)

> **Superseded by `docs/release/cp15/PRODUCTION_CHECKLIST.md`** (CP15). Kept for history; its T1 procedure is replaced there (exactly-one-device rule, schedules off).

This replaces `docs/release/cp9/PRODUCTION_READINESS.md`. Every CP9 row is still here, and the CP10 rows are
marked **new**. **Nothing in this file has been run.** Each row needs the owner's explicit approval at the time
it's done.

"Applied?" comes from the repository record (main's Drizzle journal). Production itself hasn't been read; step
P0 confirms it. Account setup steps (Apple, Google, Lovable auth) are in `OWNER_SETUP_CHECKLIST.md`.

**Order:** P0 → B1 → database rows (each with its precheck and postcheck) → secrets → E1–E5 → S1 → A1–A3 →
provider activation (checklist steps 12–14) → iPhone tests T1/T2 → app build → release. Keep S2 (the daily
schedule) off until it's authorized separately.

## Before anything: read-only checks and backup
| # | Operation | Approval |
|---|---|---|
| P0 | `docs/release/cp9/PREFLIGHT_READONLY.sql` (read-only, rolled back), plus the read-only counts in `APPLE_MAPS_GATE.md` | Owner runs it |
| B1 | Full database backup (pg_dump, custom format), plus storage object counts per bucket | Yes |

## Database (additive; no existing rows rewritten or deleted)
| # | Operation | Why | Affects existing users? | Approval |
|---|---|---|---|---|
| H1 | Nothing to apply for history: Lists V2 0006–0011 are already applied. **Don't re-run them.** | - | - | Confirm with P0 |
| D1 | `security_hardening_cp9.sql` | Statuses/categories on other people's lists; block lookups | Only blocks the abuses | Yes |
| D1c | `security_conditional_restaurants_signed_out.sql`, **only if** P0 §4 shows signed-out reads | - | No | Yes |
| D2 | `keep_hidden_item_values.sql`, **before the new app ships** | Older apps erase hidden values | Protects data | Yes |
| D3 | `my_restaurants_cuisine.sql` | Cuisine | New table | Yes |
| D4 / D5 | `private_feedback.sql` and the owner admin role | Feedback | New table | **Not yet authorized** |
| D6 | `daily_notifications.sql` **without its final scheduler section**. Now includes `send_daily_push_test` (**new**, see T1). | Consent storage; nothing sends | Existing accounts start opted out | Yes |
| D7 **new** | `social_sign_in/social_sign_in_account_safety.sql` (+ precheck/postcheck) | Server-side Terms acceptance, the safe-discard check, provider readiness | New tables/functions only | Yes |
| D8 **new** | `social_sign_in/apple_account_events.sql` | Records Apple account-change notifications. For a revoked or deleted Apple ID it ends that account's sessions and device tokens; it deletes no account data. | No | Yes |
| D9 **new** | `apple_maps_cache_access.sql` | No direct reads of Apple-derived caches (signed out or signed in); resolve limited to visible places. **Revokes access only; no rows are deleted.** | Signed-out previews lose the Apple address for Apple-only places | Yes |
| D10 **new** | `passport_projection_cp10.sql` (after D1) | Other people's stamp ids and times are no longer readable; profiles get a referral count | Badges unchanged | Yes |

Each proposal has a rollback file and an isolated test (`tests/*.db.test.ts`; `supabase/tests/daily-notifications/run.sh` for D6).

## Secrets (names only, typed into Lovable → Cloud → Secrets by the owner)
| # | Names | When |
|---|---|---|
| A1 | Existing: `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_ENV`, `INTERNAL_PUSH_SECRET`, `ADMIN_PUSH_SECRET`, `APPLE_MAPS_KEY_ID`, `APPLE_MAPS_PRIVATE_KEY`; `private.secrets.internal_push_secret` | Confirm before E1 |
| A1b **new** | `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_CLIENT_IDS`, `APPLE_WEB_REDIRECT_URIS`; optional `APPLE_PLACE_CACHE_HOURS` (default 1) | Before E3/E4 |
| A2 | `APNS_ENV=production` (TestFlight and App Store builds use production APNs; Xcode development builds use sandbox) | With E1 |
| A3 | At archive time, `codesign -d --entitlements :-` shows `aps-environment = production` **and `com.apple.developer.applesignin`** | Archive |
| A4 | Delete `TICKETMASTER_API_KEY` | With E2 |

## Edge Functions
| # | Operation | Approval |
|---|---|---|
| E1 | `send-push` (CP8/CP9 consent policy) | Yes |
| E2 | Delete `search-events` (Ticketmaster) | Yes |
| E3 **new** | `delete-account`: Apple revocation (TN3194), capabilities probe, `discard_new_account` (refuses unless the server check passes) | Yes |
| E4 **new** | `apple-account-events` (no JWT; every notification is verified against Apple's published keys, issuer, audience and age). Then set the endpoint on the primary App ID (checklist step 2). | Yes |
| E5 **new** | `apple-maps`: signed-in resolve, visible places only, short cache | After D9 (it works before D9 too, using the old saved-anywhere rule) |

## Scheduler
| # | Operation | Approval |
|---|---|---|
| S1 | Unschedule the legacy engagement jobs that P0 §2 shows | Yes |
| S2 | Schedule the three daily jobs | **Keep off**; needs separate authorization |

## Controlled push test (T1). Corrected in CP10
Run this only on one explicitly authorized test account and one authorized device. **Live tests aren't
authorized yet.**
1. Install the TestFlight build, sign in as the test account, and allow notifications.
2. P0 §7 should show one more device for that account (count only).
3. Social push: `select public.notify_user('<test account uuid>', 'Test', 'Test push', '{"type":"follow_request"}')`.
4. Check it arrives and that tapping it opens the right screen. Sign out and send again: nothing should arrive.
   Sign in as a second test account on the same phone: nothing for the first account should arrive.
5. **Daily push (replaces CP9's `send_morning_explore(now())`, which is the global sender and must never be
   used as a test):** opt the test account in to that push in Profile, then run
   `select public.send_daily_push_test('<test account uuid>', 'morning_explore');`.
   - It sends one clearly labelled test message to **that account only**.
   - It returns `sent`, `no_consent`, `push_off` or `no_device`, and doesn't record a daily send.
   - Turn the switch off and run it again: it should return `no_consent` and nothing should arrive.
   - An isolated alternative with no production involvement is `supabase/tests/daily-notifications/run.sh` (check 9).

Never use the admin broadcast, a sender function (`send_good_morning_fun_fact`, `send_morning_explore`,
`send_evening_explore`, `send_local_time_push`) or any other account.

## Sign-in test (T2) **new**
Follow `docs/social-sign-in/IPHONE_TEST_PLAN.md` on the authorized test accounts. It covers new Apple/Google
accounts (setup and Terms before any push, timezone or invite), connecting to an existing email account, Hide My
Email, safe discard, deletion with revocation, and the Apple ID being disconnected in Settings.

## Release order
1. D2 is live before the new app is released.
2. The app's new screens degrade safely when D3/D4/D6–D10 aren't applied. Provider buttons stay hidden until
   D7 is applied and the providers are on.
3. App Store Connect privacy labels (`docs/APP_PRIVACY_LABELS.md`): add Identifiers → User ID if it isn't
   already listed (the Apple/Google identity); everything else is as in CP9.

## Rollback
Each `db/proposals/**/*_rollback.sql` restores the previous state. D3/D4/D7/D8 rollbacks delete what those
tables hold, so back up first. For Edge Functions, redeploy the previous version. Providers can be switched off
in Lovable auth settings; the buttons then disappear on the next launch. Re-run P0 after every step.
