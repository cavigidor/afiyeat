# Afiyeat 1.1: what is implemented, deployed, physically tested and publicly released (29 Dec 2026)

A checkpoint counts as **complete** only when it has been publicly released and physically tested. Having code
is not enough.

## Columns

- **Implemented:** the code is on `release/1.1-cp26.2` (draft PR #40, head below). Tests are automated tests and browser checks only.
- **Deployed:** changes are live in production, in the database (Path A steps) or in Edge Functions. The app and website code isn't deployed anywhere until `main` is merged and published.
- **Physically tested:** verified on a physical iPhone, against `docs/release/consolidated/IPHONE_ACCEPTANCE.md`.
- **Publicly released:** available to the public on afiyeat.com or in the App Store.

## Facts behind the table

- **`main` = `ee662a9`.** It has none of the CP1–CP27 app code (no checkpoint commit is an ancestor). afiyeat.com serves the old site, and the App Store has 1.0.
- **Production database:** Path A steps 3a–11a are applied (`claude/path-a-migration-log.md`).
- **Edge Functions deployed:** `apple-maps`, `shared-photo-cleanup`, `delete-account`, `send-push`.
- **iPhone acceptance:**
  - No physical acceptance run is recorded for any checkpoint.
  - Native builds 2026122301 and 2026122901 are compiled or scripted only.
  - Whatever build is on your phone, it registers for push: refreshed 29 Dec 20:49 UTC.
- **TestFlight:** none.

## Status by checkpoint

| Checkpoint | Implemented | Deployed | Physically tested | Publicly released |
|---|---|---|---|---|
| CP1–CP7 (Ticketmaster removal, preset lists, map-first Explore, quick save, presets, achievements, private feedback) | Yes | Backend parts: feedback (5a) | No | No |
| **CP8 notification improvements** | Yes | Tables, consent and senders (6a); legacy jobs removed (6b); `send-push` with the consent policy (11a). **Daily schedule not activated** | **No.** No push has been delivered and verified | No |
| **CP9 release readiness** | Yes | Hidden values (3a), security (3b), cuisine (4), APNs fallback in `send-push` (11a) | No | No |
| CP10 social sign-in | Yes | Backend (7a–7c), `delete-account` (11b). **Providers off** (blocker 1) | No | No |
| CP11 official collections | Yes | Table (9b); nothing published | No | No |
| CP12 Apple Notes import | Yes | n/a | No | No |
| CP13 My Passport | Yes | Projection (9) | No | No |
| CP14 Surprise Me | Yes | n/a | No | No |
| CP15 / CP15.1 shared lists, compact editors | Yes | Shared lists V2 (9c), `shared-photo-cleanup` (11f) | No | No |
| **CP16 visual identity** | Yes | n/a (frontend) | No | **No.** The live site still has the red theme |
| CP17 guest browsing | Yes | Readers and rate limit (9d, 9d.1). Signed-out previews closed | No | No. Go-live controls open (blocker 6) |
| CP18 | Deferred | n/a | n/a | n/a |
| **CP19 public homepage** | Yes, plus the 29 Dec copy pass | n/a (frontend) | No | **No.** The live homepage is "Your food journey" |
| CP20–CP23 loading, launch, globe, motion | Yes | n/a | No | No |
| CP24 selected shared items | Yes | Tables (9e) | No | No |
| CP25 Explore map | Yes | n/a | No | No |
| CP26 / 26.1 / 26.2 geography | Yes | Passport projection only (9) | No | No |
| CP27 Google Maps portability | Yes | n/a | No | No |
| Achievement dismissal (1.1) | Yes | n/a | No | No |
| Scroll-axis correction (1.1) | Yes | n/a | **No.** Open until checked on a physical iPhone | No |

## Release blockers

Unchanged from `claude/release-1.1-cp26.2-status.md`, plus:

- **Notifications (step 14):** the controlled delivery test has not been run (`docs/release/notifications/DELIVERY_TEST_PLAN.md`).
- **Notifications (step 12):** the daily schedule activation hasn't been approved (`docs/release/notifications/ACTIVATE_DAILY_SCHEDULE.sql`).
- **Website:** the merge to `main`, the Lovable preview build failure and Publish are all pending (`docs/release/website/ROLLOUT.md`).
