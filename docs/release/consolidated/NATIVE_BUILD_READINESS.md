# Afiyeat 1.1 • Native-build readiness, CP1–27

**18 December 2026, prepared with the CP27 corrections.** This covers CP1–17, CP15.1 and CP19–27. CP18 remains
deferred. The checklist grants no permission. Every build, installation, production change, deployment, merge,
TestFlight upload and submission still needs its own approval. It extends [release readiness](RELEASE_READINESS.md)
(written at CP24), the [dependency gate](DEPENDENCY_SECURITY.md) and the [iPhone acceptance sheet](IPHONE_ACCEPTANCE.md).

## 1. Candidate

The CP25–27 work is a chain of draft PRs. None is merged.

| Layer | PR | Head at writing |
|---|---|---|
| Cumulative base `release/consolidated-qa` (CP1–24) | #28 merged | `135b62f` |
| Dependency security (Capacitor 8.4.3 and others) | #29 → `release/consolidated-qa` | `e9a99d1` |
| Release blockers (9d.1 guest rate limit, shared-photo cache header, 9e recovery files) | #30 → #29 | `c3f9238` |
| CP25 Explore map | #36 → #30 | `6cd3be0` |
| CP26 Passport geography, plus the CP25 corrections | #37 → #36 | `c40c2c4` |
| CP27 Google Maps import and export, plus corrections | #38 → #37 | see PR #38 |

- [ ] PM approval of each layer, in order (#29, #30, #36, #37, #38). The function-only PRs #31–35 deploy
      functions and are not part of the app build.
- [ ] One **pinned 40-character SHA** for the build, an integration of the approved layers into
      `release/consolidated-qa` (or the approved head of #38, which contains all of them). Check ancestry as in
      release readiness §Isolated native preparation: `b706c3f`, `135b62f`, `e9a99d1`, `c3f9238`, `6cd3be0` and
      `c40c2c4` must all be ancestors.
- [ ] A new, unused build number above `2026121602` (the last local unsigned build). Before signing for
      distribution, confirm it is also free in App Store Connect.

## 2. Build checks (on the pinned SHA, fresh checkout)

| Check | Expected (CP27 corrections run, Linux) |
|---|---|
| `npm ci` from the committed lock; `bun install --frozen-lockfile` | Pass; one `fflate` 0.8.3 |
| `npm audit --omit=dev` | 0 |
| `npm test` | 124 files, 1,912 passed, 5 skipped (the skipped cases are real-Postgres and run with `supabase/tests/geo-backfill/run.sh`) |
| `npm run typecheck`, `npm run lint` | 0 errors; lint 0 errors, 27 earlier warnings |
| `npm run build`, `npm run build:demo` | Pass; both emit `assets/takeout.worker-*.js` |
| `npm run motion:check`, `npm run globe:check` | 54/54 and 59/59 at CP24/CP26. Rerun on the pinned SHA |
| Bundle markers (release readiness) | `dist` points at `dmlkjpjubneqhbqoxlct` and contains no demo or QA markers |
| `cap sync ios`, then `scripts/release/verify-native.sh` (unsigned `xcodebuild … CODE_SIGNING_ALLOWED=NO`) | Pass on the Mac. **Do not press Run or Archive** without approval |

Native configuration to confirm in the verify run:
- Bundle `com.afiyeat.app`, team `A7V4PN4DWK`, marketing version 1.1, deployment target iOS 15.0, Capacitor 8.4.3.
- `NSLocationWhenInUseUsageDescription` (CP25 "you are here" dot) is present.
- `applinks:afiyeat.com` and the native auth bridge.
- CP27 needs no new native permission, URL scheme or plugin. Google Maps links hand off as universal links, as
  directions already do. The Takeout reader runs in a module Web Worker served from `capacitor://localhost`, and
  falls back to the main thread if the WebView refuses the worker. Which path runs is part of iPhone acceptance.

## 3. Per-checkpoint readiness

"Backend before install" lists what the hosted backend must have before the build is installed for acceptance.
Step numbers follow the [hosted sequence](RELEASE_READINESS.md#hosted-sequence).

| CP | Feature | Automated evidence | Backend before install | iPhone sheet |
|---|---|---|---|---|
| 1 | Ticketmaster removed | removeTicketmaster | Keep `search-events` (11d) unchanged for older clients | §2 |
| 2, 5 | Preset-only lists, more presets | listPresets, expandPresets, presetFields | Lists V2 0006–0011 (applied 22 Nov; do not re-run) | §3 |
| 3, 4 | Map-first Explore, Quick Save | exploreMapFirst, quickSave, mapSearch | Step 8 `apple_maps_cache_access`, then function 11e; `APPLE_PLACE_CACHE_HOURS` unset | §2, §4 |
| 6, 13 | Achievements, My Passport | achievements, myPassport | Step 9 `passport_projection_cp10` | §6 |
| 7 | Private feedback | privateFeedback.db | 5a, plus 5b owner-admin check | §11 |
| 8 | Notification consent | dailyNotificationsNoSchedule.db, sendPushDelivery | 6a, 6b (legacy jobs, including `daily-news-refresh`), 11a; scheduler **off**; APNs per environment | §12 |
| 9 | Hidden values, photos, hardening | keepHiddenValues.db, securityHardening.db | **3a before any 1.1 install**; 3b; 3c only if preflight needs it; 4 (My Restaurants cuisine) | §3, §5 |
| 10 | Apple and Google sign-in, deletion | socialAuth, accountSetup.gate, deleteAccount.handler | 7a→7b→7c, 11b; Google provider; **Sign in with Apple stays disabled** (11c held) | §13, §14 |
| 11 | Official Picks | officialCollections.db | 9b; no publication | §9 |
| 12 | Apple Notes import | notesImport parser, plan, sheet (unchanged by CP27) | None beyond Lists V2 | §7 |
| 14 | Surprise Me | surpriseViewItem | None | §8 |
| 15, 15.1 | Release candidate, shared lists, compact editors | sharedListsV2.db, sharedListParity, compactEditor | 9c, then 11f | §9a, §10 |
| 16 | Visual identity | designSystem | None (fonts bundled, licences in `public/licenses`) | Guest… |
| 17, 19 | Guest browsing, public homepage | guestBrowsing.db, guestFlows, homepage | Section 16 preflight after 9b and 9c, then 9d with CP17 postcheck, then **9d.1 rate limit** (PR #30) | Guest… |
| 20, 21 | Revalidation, launch | nativeLoading, sessionRecovery, consolidatedRoutes, launchReveal | None | CP20, CP21 |
| 22 | My World globe | myWorld, globeCanvas, `globe:check` | None (NOAA and Natural Earth data bundled) | CP22 |
| 23 | Motion | movePersonalItem, motionCorrections, `motion:check` | None | CP23 |
| 24 | Bulk list actions | cp24LocationSelection, cp24CopyReview, cp24SelectedSharedItems.db | 9e after 9c (recovery files in PR #30) | CP24 |
| 25 | Explore map: tappable places, compass, location dot | exploreMapFirst, cp25Location, cp25PlaceMap | 11e (MapKit token). The app loads MapKit JS ≥ 5.78.1 (`PlaceLookup`) from Apple. No new SQL | CP25 |
| 26 | Geography fields, regional My World | cp26Geo*, cp26ApplyGeo, cp26BackfillConfirm | Owner details (in production since 22 Nov); step 4 for My Restaurants cuisine. `cp26_geo_backfill.sql` and `classify-geography` are **deferred** owner decisions | CP26 |
| 27 | Google Maps import and export | cp27* (102 tests) | Owner details (in production since 22 Nov). **Nothing new**: no SQL, function, secret or Google API | CP27 |

## 4. Outstanding backend prerequisites (identified, not changed)

Production was not queried for this document; nothing here was checked against or changed in production. The last
recorded state (17 Dec, 23:10 ET) was: nothing applied, the Path A window planned for 18 Dec after the
fresh export, using `READINESS_AND_FINAL_SEQUENCE_20261218.md` v3. **Confirm the actual outcome of that window
with a read-only preflight before installing anything.**

- [ ] Path A SQL steps applied and verified in order, at least those the installed features need:
      **3a** (gate for any 1.1 install), 3b, 4, 5a/5b, 6a/6b, 7a–7c, 8, 9, 9b, 9c, section 16, 9d, 9d.1 and 9e.
      Each step has its own approval and postcheck.
- [ ] Function deployments, one by one from their reviewed PRs: 11e after 8, 11f after 9c, 11b after 7a, 9c and
      11f, and 11a after 6a. 11c stays held while Sign in with Apple is disabled. 11d is unchanged. **Never "deploy all".**
- [ ] Secrets inventory, names only: Apple Maps (MapKit), APNs (`APNS_ENV` per channel), push and database
      counterparts, Google provider. No values in chat or logs.
- [ ] Hosted checks after the window: the `max-age=60` shared-photo header, the guest 429 behaviour, Data API
      schema exposure, and anonymous sign-ins disabled.
- [ ] Still open from earlier gates: Apple Maps licensing confirmation (owner), admin row ownership (5b), and the
      drill VM cleanup.
- Not required for this build (deferred owner decisions):
  - CP26 geographic backfill and `classify-geography`.
  - CP27 Places API resolution, Data Portability or OAuth, and Google ID columns.
  - A shared-photo signing function (after 1.1).

## 5. Content, privacy and listing (before distribution, not before an acceptance install)

- [ ] **Privacy and Terms.** The effective dates disagree (pages say 8 Dec; consent constants say 7 Oct). CP27
      adds no server-side data flow: Takeout files are read on the phone; the only data stored are the person's
      chosen places, optional notes and links, in their private lists. Whether the policy should mention
      Google Takeout import and Google Maps hand-off is a wording decision for the owner.
- [ ] **App Privacy labels.** CP27 adds no data type collected by Afiyeat's servers. Location: place search can
      pass approximate coordinates to the `apple-maps` function to bias results (existing behaviour, before
      CP25). The CP25 dot itself is drawn on the device. Re-check the location and user-content labels against
      the final build.
- [ ] **Listing.** Reconcile the 1.0/1.1 metadata, use current screenshots, omit Picks claims until real content
      exists, and replace the provisional Apple sign-in mark.
- [ ] **CP27 host list.** Re-check the transcribed Google domain list against Google's published list.

## 6. Acceptance install (separate approval)

- [ ] Section 4 prerequisites met on the intended backend, with 3a confirmed and 9c/9e for shared-list features.
- [ ] Record the header rows of the [iPhone acceptance sheet](IPHONE_ACCEPTANCE.md). Run every section for
      CP1–27, upgraded and clean installs separately, with section 14 last and only with dedicated accounts.
- [ ] Device evidence specific to CP25–27:
  - real MapKit JS `PlaceLookup` taps;
  - the location dot's foreground-only lifecycle;
  - regional globe memory;
  - the Takeout worker (or fallback) under `capacitor://`, with the Files picker;
  - the Google Maps app and Safari hand-off;
  - real Takeout formats, including non-English and joined lists.
- [ ] PM review of the results before any distribution archive. TestFlight and App Store submission are separate
      approvals.

## 7. Stop rules

Stop and return to the PM on any of the following: an unapproved production change; a privacy leak or a hidden
value shown or exported; a wrong-account action; data loss or a false success; a broken upgrade; a crash; or an
inaccessible critical path. Stop also if any prerequisite in section 4 can't be confirmed read-only.
