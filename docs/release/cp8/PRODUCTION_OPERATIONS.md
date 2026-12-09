> **Superseded by `docs/release/cp9/PRODUCTION_READINESS.md`.** Correction: TestFlight builds use the **production** APNs environment, not sandbox (A2 below was wrong); only Xcode development builds use sandbox.

# CP8 - outstanding production operations

Nothing below has been run. Each step needs separate owner authorization.
"Before the iPhone test" = safe to apply ahead of the consolidated iPhone test,
because nothing starts sending. "At release" = keep disabled until release.

## 0. Read-only checks first (no changes)
Run in the Supabase SQL editor; paste the results back for review.
```sql
-- Scheduler: which engagement jobs actually exist today
select jobid, jobname, schedule, active, command from cron.job order by jobname;
-- Roles and grants the CP7/CP8 proposals rely on
select role, count(*) from public.user_roles group by role;
select proname, proacl from pg_proc where proname in ('has_role','claim_device_token','notify_user');
select grantee, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'device_tokens' order by grantee, privilege_type;
select defaclrole::regrole, defaclobjtype, defaclacl from pg_default_acl;   -- default privileges
-- Secrets present (names only, never values)
select name from private.secrets order by name;
-- Profiles with a saved, usable time zone
select count(*) filter (where timezone is null) as no_tz, count(*) as total from public.profiles;
```

## 1. Database
| # | Operation | When | Notes |
|---|---|---|---|
| D1 | Apply `db/proposals/daily_notifications.sql` as a new migration, **without its last scheduler section** (split: tables/functions now, cron in S1) | Before the iPhone test | Creates `notification_consents`, `notification_settings`, `daily_push_sent`, `release_device_token`, the senders. Sends nothing by itself. The app's Profile switches start saving. |
| D2 | Apply `db/proposals/private_feedback.sql` (CP7) | Before the iPhone test, after check 0 | Not yet authorized (PM, CP8 brief). |
| D3 | Grant the owner admin: `insert into public.user_roles (user_id, role) values ('<owner uuid>', 'admin');` | With D2 | Not yet authorized. |

## 2. Edge Function
| # | Operation | When | Notes |
|---|---|---|---|
| E1 | Deploy `send-push` (CP8): consent + account switch enforced for every caller; admin sends must name `consent_kind`; recipient tag, Explore deep link, collapse id, 3-hour expiry for daily pushes; tokens redacted in logs | Before the iPhone test (after D1) | Social pushes keep working; before D1 it fails closed only for daily/manual sends. |

## 3. Scheduler
| # | Operation | When | Notes |
|---|---|---|---|
| S1 | Unschedule `good-morning-treat`, `daily-prompt`, `weekly-suggestions`, `weekly-digest`, `inactivity-reminders` **where check 0 shows them** | Before the iPhone test (recommended) | They push without consent. The proposal's statement only touches jobs that exist. |
| S2 | Schedule `good-morning-fun-fact`, `morning-explore`, `evening-explore` (`*/15 * * * *`) | At release, or a short window for the iPhone test | Only reaches accounts that opted in. |
| S3 | Rollback | Any time | `select cron.unschedule(jobname) from cron.job where jobname in ('good-morning-fun-fact','morning-explore','evening-explore');` |

## 4. APNs and app build
| # | Operation | When |
|---|---|---|
| A1 | Confirm Edge Function secrets exist (names only): `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_ENV`, `INTERNAL_PUSH_SECRET`; and `private.secrets.internal_push_secret` | Before the iPhone test |
| A2 | `APNS_ENV=sandbox` for Xcode/TestFlight-internal builds; `production` for the App Store build | At release |
| A3 | App Store build: `aps-environment` resolves to production at archive/export (currently `development` in App.entitlements, correct for Xcode runs) | At release |
| A4 | App Store Connect privacy answers: add Identifiers → Device ID and User Content → Customer Support (docs/APP_PRIVACY_LABELS.md) | At release |
