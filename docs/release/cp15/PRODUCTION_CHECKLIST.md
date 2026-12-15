# Afiyeat 1.1 — production checklist (CP1–CP14, CP15 final release candidate, CP15.1)

For the cumulative release follow [Release readiness](../consolidated/RELEASE_READINESS.md).
Keep this file for the individual verification and rollback details. Earlier CP9 and CP10 deployment sequences are historical.

**Nothing in this file has been run, and none of it is authorized by the CP15 prompt.** Every step needs the
owner's explicit approval at the time. 🔑 = needs the owner's own Apple, Google or Lovable/Supabase access.
Secrets are named, never written down.

**Production state used:** none — the read-only preflight results have not been received. Every SQL file was
written and tested against the repository's migration history (`supabase/migrations` plus main's Drizzle
journal) in isolated databases, never against production. Step 1 confirms that history; **any difference from
what a step expects stops the sequence at that step.**

**CP15.1** adds shared-list database and Storage changes in **9c**, the cleanup worker in **11f**, and the revised `delete-account` in **11b**.

**CP17** adds guest browsing in **9d**. Its preflight (section 16, `docs/release/cp17/PREFLIGHT_READONLY.sql`) runs **after 9b/9c, immediately before 9d** — not with sections 1–15 — because it checks for `official_collections`.

**Tested as a whole:** `tests/releaseSequence.db.test.ts` replays every repository migration, then steps 3a–9d
below **in this order, each twice**, and checks row security on every public table, API-reachable grants, which
`SECURITY DEFINER` functions a signed-out caller can run, that no schedule is created, and that an older app's
ordinary list and My Restaurants reads/writes still work. The notification SQL also passes the real-Postgres
harness (`supabase/tests/daily-notifications/run.sh`, 16 checks).

---

## 0. Rules for the whole sequence

- **One step at a time.** Apply → run its verification → re-run preflight section 10 → continue. Stop at the first surprise.
- **Never re-run already-applied migrations.** Lists V2 `0006`–`0011` (in `drizzle/migrations`, mirrored as the six
  `supabase/migrations/2026102…`–`20261122…` files for local tests) are applied in production. Never run
  `supabase db push` or any command that replays `supabase/migrations` against production. The mirrors' SQL was
  compared with main's Drizzle files (identical) and contains no data-changing statements outside function bodies,
  so an accidental replay would not change data — but it must still not be done.
- **Never replay the sequence.** The tests repeat each proposal immediately. Later steps replace earlier policies. Inspect partial state and approve a targeted recovery first.
- **Rollback rule — no destructive rollbacks after real use.** Each file has a `_rollback.sql`. Rollbacks that
  `DROP TABLE` (4, 5a, 7a, 7b, 9b) would erase what users created after deployment (cuisine, feedback, Terms
  acceptances, Apple account events, Picks designations). Once a table may hold real data, **fix forward** instead
  (a corrective proposal), or take a dump of that table first and get explicit approval.
- **Daily engagement schedules stay off** (step 12). Never run a global sender as a test: `send_good_morning_fun_fact`,
  `send_morning_explore`, `send_evening_explore`, `send_local_time_push`, or the admin broadcast.
- **Keep Ticketmaster for older clients.** The website (published from `main`) and builds made before CP1 still
  call `search-events`. Its source is kept unchanged in this branch (`supabase/functions/search-events`, identical
  to `main`) so no repo-driven deploy can remove it. Keep it deployed and keep `TICKETMASTER_API_KEY` until `main`
  ships the CP1 code and old builds are gone; retiring it is a separate, later approval.
- **Website compatibility.** The website deploys from `main` and still runs older list code. Step 3a must be live
  before any 1.1 install, because older clients erase hidden-field values without it.
- **Lovable Cloud** may apply SQL through its own migration flow. If so, use these exact files in this order and
  record each one; never let it regenerate them.
- **Supabase default table grants** include `TRUNCATE`, `REFERENCES` and `TRIGGER` for `anon`/`authenticated`.
  PostgREST can't exercise them; the release's checks therefore cover `SELECT/INSERT/UPDATE/DELETE`. No change.

---

## 1. Read-only preflight 🔑 (one file, one run)

| | |
|---|---|
| **File** | `docs/release/cp15/PREFLIGHT_READONLY.sql` — the consolidated package (supersedes the CP9 file). Paste into the Supabase SQL editor as the project owner, run once, copy all results back. |
| **Requires** | Nothing. |
| **Effect** | None. It runs inside `BEGIN READ ONLY … ROLLBACK`, with a 30 s statement timeout. It never prints secret values, tokens, emails or job commands. |
| **Reports** | 1 migration history (Drizzle record vs repository, Supabase record) · 2 cron jobs · 3 which tables exist · 4 policies, grants, function privileges and data-integrity counts · 5 admin role counts · 6 storage buckets/policies · 7 device counts · 8 secret names · 9 cache retention · **10** which proposal objects already exist (so nothing is applied twice) · **11** API grants on private tables · **12** Apple-derived data provenance counts · **13** statuses the shared vocabulary reads differently (Seen, Went…) · **14** account/list/storage counts for the backup record |
| **Verify** | Section 1b: 12 rows, all `applied = true`. 1c: no rows. Section 10: all `false` before step 3 (any `true` means that step was already applied — tell the PM). |
| **Existing users** | Not affected. |
| **If it errors** | The rest of the transaction is skipped. Note the section, comment that statement out, run again. |

## 2. Verified backup 🔑 (nothing below starts without it)

| | |
|---|---|
| **Command** | `pg_dump -Fc --no-owner "$DB_URL" -f afiyeat-pre-1.1-$(date +%Y%m%d).dump` (the connection string comes from the dashboard; never paste it into chat). Storage: record object counts and total size per bucket (preflight section 14). |
| **Requires** | Step 1. |
| **Effect** | A file on the owner's machine. Production unchanged. |
| **Verify — listing is not proof** | (a) `pg_restore --list <dump> \| wc -l` and record it. (b) **Restore test in an isolated database:** `createdb afiyeat_restore_test && pg_restore --no-owner -d afiyeat_restore_test <dump>` on a local Postgres 15+ (or a throwaway Supabase branch), then compare `select count(*)` of `auth.users`, `restaurants`, `custom_lists`, `custom_list_items`, `custom_list_item_owner_values` with preflight section 14. Equal counts = the backup can actually be restored. Drop the test database afterwards. |
| **Existing users** | Not affected. |
| **Rollback** | N/A. Keep the dump until 1.1 has been live for 30 days. |

---

## 3. Security and data preservation

### 3a. `db/proposals/keep_hidden_item_values.sql` — **must be live before any 1.1 install**
- **Requires:** 2.
- **Effect:** a trigger keeps values in fields a list currently hides, so older clients (website, pre-1.1 builds) can't erase them on edit.
- **Verify:** preflight section 10 → `custom_list_items_keep_hidden_values = true`; `tests/keepHiddenValues.db.test.ts` describes the behaviour.
- **Existing users:** protects their data; nothing visible.
- **Rollback:** `keep_hidden_item_values_rollback.sql` (drops the trigger only; no data loss). Prefer leaving it on.

### 3b. `db/proposals/security_hardening_cp9.sql`
- **Requires:** 2.
- **Effect:** people can't add or edit statuses/categories on lists they don't own; block lookups become safe (`is_blocked_pair`).
- **Verify:** preflight 4a/4c show the new policies and function; preflight 4d count stays as before (existing rows aren't changed).
- **Existing users:** only abuse is blocked.
- **Rollback:** `security_hardening_cp9_rollback.sql` (restores the previous policies; no data change).

### 3c. `db/proposals/security_conditional_restaurants_signed_out.sql` — **only if** preflight 4a shows signed-out reads of `restaurants`
- **Requires:** 3b.
- **Effect:** removes signed-out reads of `restaurants`; shared previews keep working through their definer function.
- **Verify:** as `anon`, `select count(*) from restaurants` → permission denied / 0; a signed-out shared link still previews (acceptance 10).
- **Existing users:** none visible.
- **Rollback / forward-fix:** re-create the removed policy from preflight 4a's output.

## 4. My Restaurants cuisine — `db/proposals/my_restaurants_cuisine.sql`
- **Requires:** 3a.
- **Effect:** new owner-only table `restaurant_owner_values` (Cuisine on My Restaurants places).
- **Verify:** preflight 10 → `restaurant_owner_values_touch = true`; preflight 11 → no anon rows for the table.
- **Existing users:** no change until they add a cuisine. Achievements' "Around the World" starts counting My Restaurants cuisines.
- **Rollback:** before anyone saves a cuisine: `my_restaurants_cuisine_rollback.sql`. **After:** forward-fix only (the rollback drops the table and its data).

## 5. Feedback and admin access

### 5a. `db/proposals/private_feedback.sql`
- **Requires:** 3a.
- **Effect:** `feedback_submissions`. **Ordinary users can only insert** (rate-limited, duplicate-tap safe); **nobody can read the table through the API** — not even the author. Admins read through `feedback_for_period` / `feedback_for_week`, which check the role first and return no account id (a per-report hash only).
- **Verify:** as an ordinary user `select * from feedback_submissions` → permission denied; `select * from feedback_for_week(current_date)` → not authorized.
- **Existing users:** Shape Afiyeat starts saving.
- **Rollback:** before any submission only. After: forward-fix.

### 5b. Owner admin role 🔑
- **Command:** in the SQL editor as the database owner: `insert into public.user_roles (user_id, role) values ('<owner account uuid>', 'admin') on conflict do nothing;` (look the uuid up in Authentication → Users; never via user metadata).
- **Requires:** 5a.
- **Effect:** the owner can read feedback and curate Afiyeat Picks. Nobody can grant this to themselves.
- **Verify:** preflight 5 → `admin` count 1; in the app, Shape Afiyeat admin view opens for the owner only.
- **Existing users:** none.
- **Rollback:** `delete from public.user_roles where user_id = '<uuid>' and role = 'admin';` — removal is respected at once (drafts become invisible to that account; CP15 test).
- **Weekly report automation:** not configured (not authorized). Manual export only: `docs/release/cp7` + `scripts/feedback`.

## 6. Notification tables and consent (schedules off)

### 6a. `db/proposals/daily_notifications_without_schedule.sql`
- **Requires:** 3a.
- **Effect:** consent storage and per-push controls, the global push switch, account/device-token isolation, `release_device_token` (a phone may give up its own registration while signed out; it needs the token and the account), and the targeted `send_daily_push_test`. **Schedules nothing.** Existing accounts start opted out (explicit engagement consent, off by default).
- **Verify:** preflight 10 → `send_daily_push_test = true`; preflight 2 → no new jobs; real-Postgres harness passed all 16 checks (7 AM / 8 AM / 5 PM local, DST and year end, no duplicates, consent per push, account switch, overlapping runs).
- **Existing users:** Profile → Notifications shows switches, all off.
- **Rollback:** no rollback file. The step only adds tables and functions and schedules nothing; consent rows are people's own choices, so fix forward rather than dropping anything.

### 6b. Unschedule legacy engagement jobs that preflight 2 lists
- **Command:** for each of `good-morning-treat`, `daily-prompt`, `weekly-suggestions`, `weekly-digest`, `inactivity-reminders` that exists: `select cron.unschedule('<jobname>');`. **Keep `purge-expired-place-cache`.**
- **Requires:** 6a.
- **Effect:** no unconsented engagement pushes.
- **Verify:** `select jobname from cron.job order by 1;` → only `purge-expired-place-cache` (plus any non-engagement jobs preflight showed).
- **Existing users:** they stop receiving the old engagement pushes.
- **Rollback:** re-schedule from preflight 2's recorded schedule (not recommended).

## 7. Social sign-in backend (in this order)

### 7a. `db/proposals/social_sign_in/social_sign_in_account_safety.sql`
- **Run first:** `social_sign_in_account_safety_precheck.sql`; **after:** `social_sign_in_account_safety_postcheck.sql`.
- **Requires:** 3a.
- **Effect:** server-controlled Terms acceptance (`terms_acceptances`, written by the server), no registration side effects before account setup, the safe incomplete-account discard check, and the readiness probe the app calls before showing Apple/Google.
- **Verify:** postcheck all `ok`; preflight 10 → `social_sign_in_ready`, `social_account_discard_check` = true.
- **Existing users:** email accounts unchanged; Terms records start for new sign-ups.
- **Rollback:** before any social sign-up only. After: forward-fix.

### 7b. `db/proposals/social_sign_in/apple_account_events.sql`
- **Requires:** 7a.
- **Effect:** stores and applies Apple account-change notifications (consent revoked, account deleted, email changes), in event-time order; other sign-in methods are kept.
- **Verify:** preflight 10 → `handle_apple_account_event = true`.
- **Existing users:** none until Apple sign-in is used.
- **Rollback:** before 13b is configured only.

### 7c. `db/proposals/social_sign_in/session_liveness.sql`
- **Requires:** 7a (it redefines `complete_account_setup`).
- **Effect:** an **ended session** can no longer register a device or record Terms acceptance. Note: issued access tokens are **not** invalidated by deleting refresh tokens or sessions; they stay valid until they expire (≈1 hour). This step closes the device/Terms paths for ended sessions; it does not shorten token lifetime.
- **Verify:** preflight 10 → `jwt_session_is_live = true`; `tests/sessionLiveness.db.test.ts`.
- **Existing users:** none visible.
- **Rollback:** `session_liveness_rollback.sql` (no data).

## 8. Apple Maps access — `db/proposals/apple_maps_cache_access.sql`
- **Requires:** 3b. **Must precede 11e** (the new `apple-maps` refuses lookups without this check).
- **Effect:** no direct reads of `place_cache` or the legacy `apple_place_cache` (access revoked; **no rows deleted**); adds `apple_place_ids_visible` (server-side visibility check).
- **Verify:** preflight 11 → no anon/authenticated SELECT on either cache table.
- **Existing users:** signed-out shared previews show no Apple address for Apple-only places; everything else unchanged.
- **Rollback:** `apple_maps_cache_access_rollback.sql` (re-grants reads; no data).

## 9. Passport privacy — `db/proposals/passport_projection_cp10.sql`
- **Requires:** 3b.
- **Effect:** people read only their own referral stamps; other profiles show a count. Badges unchanged.
- **Verify:** as user A, `select count(*) from passport_stamps where user_id <> auth.uid()` → 0.
- **Existing users:** none visible.
- **Rollback:** `passport_projection_cp10_rollback.sql` (no data).

## 9b. Afiyeat Picks — `db/proposals/official_collections.sql` (CP11, **updated in CP15**)
- **Requires:** 8 (it redefines `apple_place_ids_visible`), 5b for curating.
- **Effect:** the official-collection designation and its readers. CP15 changes:
  - **Drafts are visible only to their editorial owner** (an admin who owns the list); other admins can't read them; removing the admin role hides the owner's drafts at once.
  - **An official list stays private:** trigger `official_list_stays_private` refuses any visibility change until the designation is removed (the app explains why).
  - **`my_official_list_ids()`** lets Achievements / My Passport leave the curator's editorial lists out reliably; a temporary failure now shows an error instead of wrong statistics.
  - Published items expose only name, editorial note (the item's ordinary note — never hidden owner-only details) and Apple Place ID.
  - **It creates no content.** No collections, accounts or lists.
- **Verify:** preflight 10 → `get_official_collections`, `my_official_list_ids`, `official_list_stays_private` = true; as an ordinary user `select * from get_official_collections(null)` → no rows.
- **Existing users:** nothing appears until something is published.
- **Rollback:** `official_collections_rollback.sql` before anything is designated; after that, forward-fix (it drops the designations; the lists stay as their owner's private lists).
- **Publishing:** later, separately approved, verified content only (`docs/release/cp11/AFIYEAT_PICKS.md`). Don't publish demo content.

## 9c. Shared lists V2 and safety corrections — `db/proposals/shared_lists_v2.sql`

- **Requires:** 3b and the production-equivalent migration sequence. Back up database **and** Storage, run preflight §15, and retain the before/after counts of legacy statuses and dated/undated visits. If the earlier CP15.1 proposal is already present anywhere, compare its historical visit dates with a pre-proposal backup before moving forward.
- Apply this proposal as one transaction. It seeds a wishlist and completed status for each list, maps the existing items by their legacy status, and preserves each original visit date including null. The legacy status column remains available to the website and old app. The database protects hidden field values and validates same-list references and immutable identities.
- The private `shared-list-images` bucket requires a visible item, an unblocked membership and a matching photo record for reads. The app requests signed download URLs for up to 60 seconds, keyed to the active account. Revocation stops **new** requests. Previously issued bearer URLs can work until expiry or object removal, and already downloaded bytes can persist. Supabase callers with Storage signing access can request their own expiry. Keep the bucket private and client-facing Storage privileges at the documented minimum. [Supabase Storage signed downloads](https://supabase.com/docs/guides/storage/serving/downloads)
- Database deletion records shared photo paths transactionally. An interrupted upload can be picked up by the maintenance sweep after 24 hours. Use the Storage API through 11f to remove files. Keep queue entries as tombstones so a pending retry cannot delete a newly reused key.
- Conversion publishes the list, status mapping, categories and items in one transaction. The source and recipient identify the same active shared copy on retry. Notes and supported photos require opt-in. Photo copies follow separately, with a result and retry for incomplete transfers.
- **Verify:** preflight §15 catalog, grants and bucket settings. Compare visit-date counts against the backup, check that no items are missing their mapped status and every list has a wishlist and completed status. Exercise two accounts plus an unrelated account on isolated Supabase Auth and Storage before rollout.
- **Deployment order:** 9c → shared photo cleanup (11f) → updated `delete-account` (11b) → iPhone candidate. Keep these steps in the same maintenance window. Verify the cleanup worker and the service-credential maintenance invocation before enabling the candidate.
- **Rollback:** `shared_lists_v2_rollback.sql` is for pre-use only. Once users have shared customizations, conversions or photos, fix forward. The rollback leaves the Storage bucket and objects in place.

## 9d. Guest browsing — `db/proposals/guest_browsing.sql` (CP17, CP17.1)

- **Requires:** **9b** (it adds the guest approval to `official_collections`), 3b (hardened `is_blocked_pair`), 5b for approving collections. Never apply 9d before 9b.
- **Preflight, now (after 9b and 9c):** `docs/release/cp17/PREFLIGHT_READONLY.sql` (section 16). All 16a prerequisites true (`official_collections = false` → stop, apply 9b); 16b shows nothing applied; 16c must **not** list `afiyeat_guest` among the exposed schemas.
- **Effect:** signed-out visitors can read only what is switched on: published collections an admin approved for guests, and profiles plus preset lists whose owners turned on both switches. **Everything starts off.** Readers return fixed fields only and never notes, ratings, prices, dates, places, photos, emails or settings. No Apple Maps access for guests.
- **Shared links change (CP17.1):** `get_shared_preview` is replaced. Signed out, a list link opens only when both guest switches are on (names and categories only, no addresses or Apple place IDs); a place link always asks to sign in; public recipes are unchanged; signed-in previews are unchanged. **From this step on, signed-out list links that worked before stop working until their owners opt in** — expected, per the PM decision.
- **Verify:** `docs/release/cp17/POSTCHECK_READONLY.sql` — 11 public functions, settings tables closed to app roles, exactly six readers plus their six implementations runnable signed out, all counts 0, `get_shared_preview` uses the guest rules.
- **HTTP layer** passed on a disposable local stack. Follow the [cumulative evidence and hosted checks](../consolidated/RELEASE_READINESS.md).
- **App behaviour before this step:** guest screens show "not available yet", owner switches stay hidden, and shared list and place links ask people to sign in.
- **Rollback — destructive, by hand only:** `guest_browsing_rollback.sql` **permanently deletes every owner's guest consent and every collection approval**. Run it only manually with owner approval; never from automation or a routine deploy. It keeps signed-out list and place previews closed (it does not restore the pre-CP17 preview). Re-applying 9d starts everyone at off.

---

## 10. Secrets (names only) 🔑 — Lovable → Cloud → Secrets; never in chat, tickets or the repository

| Secret | Used by | Status |
|---|---|---|
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_ENV` | `send-push` | Confirm present. `APNS_ENV=production` for TestFlight/App Store builds (sandbox fallback stays for Xcode-installed builds). |
| `INTERNAL_PUSH_SECRET`, `ADMIN_PUSH_SECRET`, DB `private.secrets.internal_push_secret` | push pipeline | Confirm present (preflight 8 lists names). |
| `APPLE_MAPS_KEY_ID`, `APPLE_MAPS_PRIVATE_KEY` | `apple-maps` | Confirm present. |
| `APPLE_PLACE_CACHE_HOURS` | `apple-maps` | **Leave unset** (= 0, the release decision). |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_CLIENT_IDS` (`com.afiyeat.web,com.afiyeat.app`), `APPLE_WEB_REDIRECT_URIS` | `delete-account` (token revocation), `apple-account-events` | New. |
| `TICKETMASTER_API_KEY` | `search-events` (older clients) | Keep (section 0). |

## 11. Edge Functions 🔑 (deploy from this branch's `supabase/functions/<name>`)

| # | Function | Requires | Effect / verify | Rollback |
|---|---|---|---|---|
| 11a | `send-push` | 6a, 10 | Consent policy for all senders; production APNs with sandbox fallback. Verify in step 14 only. | Redeploy previous version from `main`. |
| 11b | `delete-account` | 7a, **9c, 11f**, 10 | Revokes Apple tokens and stages all shared-list IDs in the database before irreversible Auth deletion. Shared-list photo folders are eligible only after the database deletion commits. Verify using dedicated accounts with real uploaded Storage objects. | Fix forward once account deletion receipts exist. |
| 11c | `apple-account-events` | 7b, 10 | New; no JWT; verifies Apple's signed notifications; 503 when Apple's keys can't be fetched (Apple retries). Then 13b. | Remove 13b endpoint, undeploy. |
| 11d | `search-events` | — | **No change; keep deployed** (section 0). | — |
| 11e | `apple-maps` | **8**, 10 | Signed-in only, server-side visibility check (fail closed), no server cache, partial results at quota. Verify: open a saved Apple-only place in the app → address with map. | Redeploy previous (its 1-hour cache would return — avoid). |
| 11f | `shared-photo-cleanup` | **9c**, 10 | Drains committed deletion records through the Storage API. Invoke as service role to sweep interrupted uploads and drain the queue. | Pause the maintenance call and fix forward. |

Run 11f periodically using the configured service credential, stored outside the repo. Repeat while work is pending. Track old rows in `shared_photo_cleanup` and outstanding entries in `account_deletion_cleanup`. A failed removal leaves the account available to retry. Shared list rows may already be gone once the deletion receipt commits. Review any unexpected Storage bucket or owner path before resolving failed Auth deletion through operator tooling.

Supabase Storage assigns the uploading user's ID to `owner_id` and uses `owner` on older schemas. The upstream Storage migration removes the legacy Auth ownership foreign key, while the Auth documentation still warns that stored objects can prevent deletion. Check the environment's catalog and verify the Auth API with an isolated account owning uploads. [Storage ownership](https://supabase.com/docs/guides/storage/security/ownership), [Auth user deletion](https://supabase.com/docs/guides/auth/managing-user-data#deleting-users), [Storage migration 0017](https://github.com/supabase/storage/blob/master/migrations/tenant/0017-drop-owner-foreign-key.sql).


## 12. Scheduler — **stays off**
The 7 AM good-morning fact, 8 AM explore-your-city and 5 PM evening pushes are **not** scheduled by any step above.

**Final scheduler activation procedure (separate, later authorization — documented, not to be run now):**
1. Steps 6a, 11a done; step 14 passed on one device; preflight 2 shows no legacy engagement jobs.
2. Run only the three schedule statements from the Scheduler section of `db/proposals/daily_notifications.sql` (`good-morning-fun-fact`, `morning-explore`, `evening-explore`, each `*/15 * * * *`; the senders check each person's local 7:00 / 8:00 / 17:00) — never the whole file over 6a without review.
3. Verify `select jobname, schedule, active from cron.job;` shows exactly the three jobs plus `purge-expired-place-cache`.
4. Watch `daily_push_sent` counts for the first local 7 AM (counts only). Only consenting users with a timezone and a device receive anything.
5. **Rollback:** `select cron.unschedule('<job>')` for each of the three — immediate, no data change.

## 13. Apple and Google configuration 🔑 (`docs/release/cp10/OWNER_SETUP_CHECKLIST.md` has the click paths)
- **13a** App ID `com.afiyeat.app`: Sign in with Apple, Push Notifications, Associated Domains enabled.
- **13b** Sign in with Apple server-to-server endpoint: `https://dmlkjpjubneqhbqoxlct.supabase.co/functions/v1/apple-account-events` (after 11c).
- **13c** Sign in with Apple key (.p8 → secrets), Services ID `com.afiyeat.web`, return URLs.
- **13d** Google OAuth client: scopes `openid email profile`; Testing mode with named testers until verified.
- **13e** Lovable auth providers with the owner's own credentials; redirect URLs `com.afiyeat.app://auth/callback`, `https://afiyeat.com/auth-callback.html`, `https://www.afiyeat.com/auth-callback.html`; manual identity linking on; calendar reminder to renew the website Apple client secret within 6 months.
- **13f** Apple Hide My Email: register the sending domain/email for private relay.
- **13g** `/auth/v1/settings` shows Apple and Google enabled. The app shows the buttons only when that's true **and** 7a's readiness probe answers.
- **13h** Official Apple sign-in artwork: replace the app's SVG with Apple Design Resources artwork (or the system button) before submission.
- **APNs:** distribution builds use production APNs; Xcode-installed builds use sandbox. The project's `aps-environment` is `development`; archive signing with the distribution profile sets production.
- **Existing users:** Apple/Google buttons appear (app and website); email sign-in unchanged.
- **Rollback:** turn the provider off in Lovable; the app hides its button on the next readiness check.

## 14. Controlled testing 🔑 (not authorized yet)
- **Push:** one explicitly authorized test account with **exactly one** registered device (`select count(*) from device_tokens where user_id = '<test uuid>'` → 1; counts only). Then `select public.send_daily_push_test('<test uuid>', 'morning_explore');` (returns `sent`, `no_consent`, `push_off`, `no_device` or `multiple_devices`; records no daily send). Social: `notify_user` for that account only. Sign-out and account-switch checks as in acceptance 12. Isolated alternative: harness check 9 and `tests/dailyNotificationsNoSchedule.db.test.ts`.
- **Account deletion:** dedicated test accounts only (acceptance 14).
- **Feedback:** submit from a test account; read as the owner admin.

## 15. After the backend steps
- Re-run preflight (sections 10 and 11 should now show every object present and no anon grants).
- Run the consolidated iPhone acceptance (`IPHONE_ACCEPTANCE.md`) sections marked **[DB]**, then **[Auth]**, then **[Push/TF]**.
- TestFlight upload and App Store submission each need separate approval.
