# Afiyeat 1.1: ordered production checklist (CP15 release candidate)

This file replaces `docs/release/cp10/PRODUCTION_OPERATIONS.md`, which is kept for history.

**Nothing in this file has been run, and none of it is authorized yet.** Each step needs the owner's explicit
approval when it is done. Steps marked 🔑 need the owner's own Apple, Google or Lovable/Supabase account.

**Preflight results:** none received yet. All the SQL below was written and tested against the repository's
migration history (`supabase/migrations` and main's Drizzle journal), not against production. Step 1 confirms
that history; any difference from what each step expects stops the sequence at that step.

**Affects existing users?**
- **No:** additive, or only changes what other people can read.
- **Yes:** something an existing user would notice, with the effect described.

## 0. Rules for the whole sequence
- Run one step at a time, run its check, then re-run the step 1 preflight.
- Every SQL file has a rollback file next to it.
- **Never re-run** the Lists V2 migrations `0006`–`0011`, or anything under `supabase/migrations`. Main's journal records them as applied.
- **Daily notification schedules stay off.** Use `daily_notifications_without_schedule.sql` only (step 6). Turning the schedules on is a separate, later decision.
- **Never run** a global sender as a test: `send_good_morning_fun_fact`, `send_morning_explore`, `send_evening_explore`, `send_local_time_push`, or the admin broadcast.
- **Don't retire Ticketmaster yet.** The live website (published from `main`) and any installed builds made before CP1 still call `search-events`. Keep that function and `TICKETMASTER_API_KEY` until `main` ships the CP1 code and the old builds are gone. The new app doesn't call it.
- Lovable Cloud may run SQL through its own migration flow. If it does, use the same files in the same order, and record each one.

## 1. Read-only preflight 🔑
`docs/release/cp9/PREFLIGHT_READONLY.sql` runs read-only inside a transaction that's rolled back. Add the read-only counts from `APPLE_MAPS_RETENTION_PLAN.md`. Send me the output and I'll reconcile it.

It confirms:
- Lists V2 0006–0011 are applied.
- Which CP9 items are still needed (signed-out restaurant reads, and existing policies).
- Whether the legacy `apple_place_cache` table still exists.
- Cron jobs.
- Device-token counts (counts only, no values).
- Auth provider settings.

## 2. Verified backup 🔑
- Take a full `pg_dump -Fc` and record its size.
- Prove it can be used: run `pg_restore --list` and check the table count.
- Record storage object counts per bucket.

Nothing below starts until this backup exists and the restore listing works.

## 3. Security and data preservation
| # | File | What it does | Affects existing users? |
|---|---|---|---|
| 3a | `keep_hidden_item_values.sql` | Older apps erase values in fields a list hides; this keeps them. **Must be live before 1.1 ships.** | Protects their data |
| 3b | `security_hardening_cp9.sql` | Stops people editing statuses or categories on other people's lists; makes block lookups safe | Only blocks abuse |
| 3c | `security_conditional_restaurants_signed_out.sql` | **Only if** step 1 shows signed-out people can read restaurants | No |

## 4. Cuisine support
| # | File | Affects existing users? |
|---|---|---|
| 4 | `my_restaurants_cuisine.sql` | No. New, owner-only table. |

## 5. Feedback storage and admin access
| # | Step | Notes |
|---|---|---|
| 5a | `private_feedback.sql` | New table. Only the person who wrote a submission can read it. |
| 5b | Grant the owner the `admin` role in `public.user_roles` 🔑 | Do this from the SQL editor as the database owner. It is never based on user metadata, and no one can grant it to themselves. |

## 6. Notification tables and consent controls (schedules off)
| # | File | Notes |
|---|---|---|
| 6a | `daily_notifications_without_schedule.sql` | Adds consent storage and controls, and the targeted test function. **Schedules nothing.** Existing accounts start opted out. |
| 6b | Unschedule only the legacy engagement jobs that step 1 lists | `good-morning-treat`, `daily-prompt`, `weekly-suggestions`, `weekly-digest`, `inactivity-reminders`. Keep `purge-expired-place-cache`. |

## 7. Social sign-in backend
Apply in this order:

| # | File | Notes |
|---|---|---|
| 7a | `social_sign_in/social_sign_in_account_safety.sql` | Run its `_precheck.sql` first and its `_postcheck.sql` after. Adds Terms acceptance (written by the server), the safe-discard check, and the readiness probe. |
| 7b | `social_sign_in/apple_account_events.sql` | Handles Apple account-change notifications. They are processed in event-time order, and other sign-in methods are kept. |
| 7c | `social_sign_in/session_liveness.sql` | An ended session can no longer register a device or record Terms acceptance. **Must come after 7a.** |

## 8. Apple Maps cache access
| # | File | Notes |
|---|---|---|
| 8 | `apple_maps_cache_access.sql` | Removes direct reads of `place_cache` and the legacy `apple_place_cache` (access revoked; no rows deleted). Adds `apple_place_ids_visible`. **Apply before deploying `apple-maps` (step 11e).** That function refuses to look anything up without this check, so deploying it first would leave Apple-only places without details. |

**Affects existing users:** signed-out shared previews no longer show an Apple address for places that only exist in Apple Maps. Everything else looks the same.

## 9. Passport privacy projection
| # | File | Affects existing users? |
|---|---|---|
| 9 | `passport_projection_cp10.sql` (after 3b) | No. Badges are unchanged. Other people's raw stamp records are no longer readable. |

## 9b. Afiyeat Picks (CP11)
| # | File | Notes |
|---|---|---|
| 9b | `official_collections.sql` (after 8) | Adds the official-collection designation and its read functions; publishing is admin-only and checked on the server. **It creates no content.** Publish collections later from an admin account (`docs/release/cp11/AFIYEAT_PICKS.md`). Affects existing users: no (nothing appears until something is published). |

## 10. Secrets (names only) 🔑
Enter values in Lovable → Cloud → Secrets. Never paste them into chat, tickets or the repository.

- **Already there (confirm):**
  - `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_ENV`
  - `INTERNAL_PUSH_SECRET`, `ADMIN_PUSH_SECRET`
  - `APPLE_MAPS_KEY_ID`, `APPLE_MAPS_PRIVATE_KEY`
  - The database secret `private.secrets.internal_push_secret`
- **New:**
  - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the Sign in with Apple `.p8` key)
  - `APPLE_CLIENT_IDS` (`com.afiyeat.web,com.afiyeat.app`)
  - `APPLE_WEB_REDIRECT_URIS`
- **Apple Maps cache:** leave `APPLE_PLACE_CACHE_HOURS` **unset**. Unset, empty or invalid all mean 0, which is the release setting.
- **APNs:** `APNS_ENV=production` for TestFlight and App Store builds.

## 11. Edge Functions 🔑
| # | Function | Notes |
|---|---|---|
| 11a | `send-push` | CP8/CP9 consent policy; production APNs with sandbox fallback |
| 11b | `delete-account` | Revokes Apple tokens (TN3194); capabilities probe; `discard_new_account` refuses unless the server check passes |
| 11c | `apple-account-events` | New. No JWT. Each notification is verified against Apple's published keys. If Apple's keys can't be fetched it answers 503 so Apple retries. Then configure checklist step 13b. |
| 11d | (no change) `search-events` | **Keep deployed** (see section 0) |
| 11e | `apple-maps` | After step 8. Requires sign-in, looks up only visible places, keeps no server cache, and caps quota use gracefully. |

## 12. Scheduler
| # | Step | Status |
|---|---|---|
| 12 | The daily schedules | **Stay off.** Not part of this release step. |

## 13. Owner-controlled Apple and Google configuration 🔑
Follow `docs/release/cp10/OWNER_SETUP_CHECKLIST.md`. Native and website steps are listed separately.

- **13a:** Sign in with Apple on App ID `com.afiyeat.app`. Push and Associated Domains stay on.
- **13b:** Server-to-Server Notification Endpoint: `https://dmlkjpjubneqhbqoxlct.supabase.co/functions/v1/apple-account-events`.
- **13c:** Sign in with Apple key, Services ID `com.afiyeat.web` and its return URLs.
- **13d:** Google OAuth client: scopes `openid`, `email` and `profile`; Testing mode and its testers.
- **13e:** Lovable auth providers, using your own credentials. Add these redirect URLs:
  - `com.afiyeat.app://auth/callback`
  - `https://afiyeat.com/auth-callback.html`
  - `https://www.afiyeat.com/auth-callback.html`

  Also turn on manual identity linking, and set a reminder that the website's Apple secret must be renewed within 6 months.
- **13f:** Register the Hide My Email sending domain.
- **13g:** Confirm `/auth/v1/settings` shows Apple and Google enabled. The app shows the buttons only when that's true **and** step 7a answers.

**Affects existing users:** Apple and Google buttons appear for everyone, on the website as well. Existing email sign-in is unchanged.

## 14. Controlled push testing 🔑 (not authorized yet)
Use only:
- one explicitly authorized test account,
- with **exactly one** registered device: the authorized test iPhone.

1. Sign in as the test account on the test iPhone (TestFlight build), and allow notifications.
2. Confirm the device count for that account is exactly **1**:
   `select count(*) from device_tokens where user_id = '<test uuid>'`
   This returns a count only, never a token. If it isn't 1, stop: sign the account out on its other devices first.
3. **Social push:** `select public.notify_user('<test uuid>', 'Test', 'Test push', '{"type":"follow_request"}')`. Run this only after step 2 shows 1.
4. **Daily push:** opt the test account in to Morning Explore in Profile, then run:
   `select public.send_daily_push_test('<test uuid>', 'morning_explore');`
   - It sends one labelled push to that account only, and only if the account has exactly one device.
   - It returns `sent`, `no_consent`, `push_off`, `no_device` or `multiple_devices`.
   - It doesn't record a daily send.
   - Turn the switch off and run it again: it should return `no_consent`, and nothing should arrive.
5. Sign out on the phone, then repeat step 3: nothing should arrive.
6. Sign in as a second test account on the same phone and repeat step 3 for the first account: nothing should arrive.

**Isolated alternative**, which touches nothing in production: `supabase/tests/daily-notifications/run.sh` (check 9) and `tests/dailyNotificationsNoSchedule.db.test.ts`.

## 15. After the backend steps
- Re-run the step 1 preflight.
- Run the iPhone acceptance groups B and C (`IPHONE_ACCEPTANCE.md`).
- The TestFlight upload and App Store submission each need separate approval.
