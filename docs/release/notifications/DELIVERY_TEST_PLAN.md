# Controlled real-device push test (checklist step 14) — prepared, NOT run

**Status:** waiting for the owner's approval. Nothing below has been sent.

This test sends **one** test notification to **one** account: the owner's, the only account with the admin role.
It does not create, change or delete any account, and it writes no daily-send record. The daily schedule stays
off throughout.

## What the read-only checks showed (29 Dec 2026, about 23:30 UTC)

| Check | Result |
|---|---|
| Owner's registered devices | 1 iOS device. Its registration was refreshed today at 20:49 UTC, so the installed app has notification permission and is signed in |
| Owner's timezone | America/Chicago (valid) |
| Owner's account push switch | On (no row, so the default applies) |
| Owner's daily consents | **None.** Daily ideas has not been turned on |
| All accounts with any daily consent | 0 |
| Scheduler | Only `purge-expired-place-cache`. No daily jobs and no legacy jobs |
| Social push triggers | 4 present: follow, follow accepted, shared-list item, friend visited your to-go place |
| `internal_push_secret` | Present (value not read) |
| Sender functions | Identical to the reviewed 6a version (md5 of each body) |
| Last push attempts (pg_net) | 20 Dec 23:00 UTC: 4 calls from the legacy `daily-prompt` job, before it was removed. **All 4 timed out at pg_net's 5-second limit.** No push has been attempted since |

## Why the iPhone gets nothing

These are listed in the order that matters:

1. **The daily notifications are switched off on purpose.** The legacy jobs were removed on 21 Dec (step 6b), and the 7 AM, 8 AM and 5 PM jobs have never been scheduled (step 12, which needs your approval).
2. **Your account hasn't opted in.** The daily pushes need explicit consent in Profile › Notifications › Daily ideas (App Review 4.5.4). Allowing notifications in Apple's dialog isn't consent. No account has opted in yet.
3. **No social event has happened since 20 Dec.** Follows and shared-list items would trigger a push, but pg_net shows no call in 9 days.
4. **Delivery through Apple has never been proven** with the current send-push (deployed 23 Dec). Two things are still unknown:
   - the `APNS_ENV` value (the function falls back to the other APNs environment once, so a wrong value delays delivery rather than blocking it);
   - whether the 5-second pg_net timeout cuts off delivery.

Device registration, permission, timezone and the account push switch are all fine.

## Timeout and APNs environment: read-only investigation (29 Dec, evening)

- **The 20 Dec timeouts:**
  - 4 legacy `daily-prompt` calls to the previous `send-push` version.
  - DNS and TLS took under 0.3 s. Then `send-push` didn't answer within 4.7–4.95 s, so pg_net 0.19.5 stopped waiting at its 5 s default.
  - `notify_user` sets no timeout of its own.
  - The cause is the function's own run time: a cold start, then signing the APNs token, then one or two APNs requests (the second only when the first environment refuses the token).
  - Whether a push still goes out after pg_net gives up can't be read now. Lovable keeps Edge Function logs for 5 days, and these calls are older.
- **Measuring it in the test:** right after step 3, open Lovable › More › Database › Manage › Edge functions › `send-push` › View logs, last 15 minutes. Together with the pg_net response and your phone, that shows the run time and whether delivery depends on the timeout.
- **If a timeout is confirmed:** the fix is prepared but not applied.
  - `NOTIFY_USER_TIMEOUT_PROPOSAL.sql` adds `timeout_milliseconds := 15000` and nothing else.
  - It is guarded by the md5 of the live function body, confirmed read-only on 29 Dec to equal migration 20260714030410.
  - The rollback is `NOTIFY_USER_TIMEOUT_ROLLBACK.sql`.
  - Both were tested on Postgres 16: they apply, refuse a second run and roll back.
- **APNs environment:** answered by the test, without opening the `APNS_ENV` secret.
  - `other_env: 0` means the first environment `send-push` tries matches your installed build.
  - `other_env: 1` means it doesn't. The one-time fallback still delivers, at the cost of an extra request.
  - Xcode-installed builds use the sandbox; TestFlight and App Store builds use production.
  - Changing `APNS_ENV` is only needed before TestFlight, if the test shows it isn't `production`. That's a separate approval.

## Steps

**Before step 1:** your iPhone must run a 1.1 build that has Profile › Notifications, signed in to your own account. Keep it unlocked with Afiyeat in the background, not open.

1. **You, on the iPhone:**
   - Go to Profile › Notifications and turn on **Daily ideas**.
   - Read the consent wording.
   - Keep **Explore your city (8 AM)** on. You can turn the others off.

   This is your own consent. Turning it on schedules nothing.
2. **Claude, read-only:** confirm that your account has a `morning_explore` consent and exactly one device. This is the counts-only query in `DIAGNOSE_READONLY.sql`.
3. **Claude, after your approval, exactly once,** in the Lovable SQL editor:
   ```sql
   select case when (select count(*) from public.user_roles where role::text = 'admin') = 1
               then public.send_daily_push_test((select user_id from public.user_roles where role::text = 'admin'), 'morning_explore')
               else 'stopped: expected exactly one admin account' end;
   ```
   Expected result: `sent`. Other possible results send nothing:
   - `no_consent`: step 1 wasn't done;
   - `push_off`: the account push switch is off;
   - `no_device`: no device is registered;
   - `multiple_devices`: more than one device is registered.
4. **You, on the iPhone:**
   - Within about a minute, a notification should arrive: "Afiyeat test" / "Test of the morning explore notification."
   - Tapping it opens Explore.
   - Note the time it arrived, or that it didn't arrive.
5. **Claude, read-only:** read the pg_net response for that call. It holds counts only, not tokens:
   - `sent: 1, total: 1` means Apple accepted it;
   - `other_env: 1` means the build's APNs environment differs from `APNS_ENV`. This settles which value `APNS_ENV` should have for this build;
   - a timeout with no response means the 5-second limit was hit. Your step 4 result then shows whether delivery still happened.
6. **Afterwards:** Daily ideas can stay on or be turned off. The test records no daily send, so a real 8 AM push isn't blocked.

**Pass:** the result is `sent`, the notification arrives on the phone, and tapping it opens Explore.

**Fail:** stop. Nothing needs undoing, because the test changes nothing except your own consent choice.

## Possible follow-ups (each needs separate approval)

- **If step 5 shows a timeout:** change `notify_user` to give pg_net 15 seconds (`timeout_milliseconds := 15000`). This is a one-function change, and its exact SQL will be prepared on request.
- **If step 5 shows `other_env: 1`:** set `APNS_ENV` to match.
  - TestFlight and App Store builds use `production`.
  - Xcode-installed builds use the sandbox.
- **After a pass:** run `SCHEDULE_PRECHECK_READONLY.sql`, then `ACTIVATE_DAILY_SCHEDULE.sql`, as a separate approval.
