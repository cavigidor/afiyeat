# Afiyeat 1.1 • Consolidated release readiness

**16 December 2026 · CP24 integration.** The cumulative candidate includes CP1–17 and CP19–24. CP18 stays deferred. This handoff covers the isolated staging checks and an unsigned local Xcode build. Production rollout and distribution require their own approvals.

| Gate | Current evidence | Next decision |
|---|---|---|
| Candidate code | Original cumulative candidate `7fdd4cc` and CP24 integration through [PR #28](https://github.com/cavigidor/afiyeat/pull/28) | Pin the resulting `release/consolidated-qa` SHA for each build |
| Dependency security | See [dependency security gate](DEPENDENCY_SECURITY.md). Do not install the previous 8.4.1 native candidate. | Resolve native packages and compile a replacement; verify residual tool findings and acceptance |
| Hosted readiness | 15 December read-only preflight of Lovable Cloud `dmlkjpjubneqhbqoxlct` identified missing protections and legacy dependencies | Repeat read-only preflight against the integration candidate before any hosted changes |
| Rollout | Proposal sources reviewed in isolation. Database restore matched its baseline and 99 of 200 Storage objects were verified | Resolve recovery coverage, compare deployed versions, and approve each production change separately |
| Device | Unsigned local preparation authorized. Physical acceptance remains open | Confirm 3a protection and CP24 backend compatibility, then authorize installation separately and run [iPhone acceptance](IPHONE_ACCEPTANCE.md) |
| Distribution | On hold | Resolve policy, provider, privacy and asset issues, approve TestFlight and submission separately |

## Provenance

[PR #28](https://github.com/cavigidor/afiyeat/pull/28) integrates the verified CP24 feature commit [`9ec8146`](https://github.com/cavigidor/afiyeat/commit/9ec814634c454c1077b8997ee377950e0a6de6dc) over `7fdd4cceed7bb2c799492a79c82eb0a0178b4e01`. This preserves the earlier checkpoints. The next paragraph records the original consolidated verification.

No inspectable Claude QA branch, commit, worktree, patch or staged, untracked or unstaged implementation surfaced in the local Afiyeat checkouts, reflogs, saved reports or GitHub heads. Cloud-only work could not be inspected. Earlier candidate directories were left intact. The interim 1,625 figure has no verified correspondence to this checkout.

A separate clone starts at [CP23B b706c3f](https://github.com/cavigidor/afiyeat/commit/b706c3fa8628460b5caffa4a9bda5e227ff53991), directly above CP23A `ee9b10e`, with [CP15.1 safety](https://github.com/cavigidor/afiyeat/commit/efbe7ea4e5cb33acaefdebac1e75ab75ff353f7a) in its ancestry. At inspection `origin/main` was `94e8099`. All 16 paths touched by the eight main-only commits matched the cumulative tree byte for byte. The original consolidation left migration history untouched. Server changes in the cumulative source are proposals for the hosted rollout.

## What changed and what the evidence means

- **CP20**. Protected reads with a permission gate suppress results while checking, paused or failed. This includes shared list metadata, items, photos, counts, comments, member identities, public and guest detail, and Picks. A later null page invalidates the earlier detail. Invalid selections, pending destinations and protected portals clear on recheck or deletion. Restored access needs a deliberate reopen. Changed name, notes and comment text stay in memory within the same shared-list screen for that item. There is no durable recovery of file inputs or every unsaved field. Personal cache behavior and visible-screen refresh remain separate. Detection starts with revalidation. There is no instantaneous remote revocation signal.
- **CP21**. A session attempt owns its answer until superseded, unmounted or replaced by an authoritative auth event. Old successes and nulls cannot replace the newer result. Errors, expiry and stalls offer retry without clearing credentials. Route tests mount the app router with controlled auth, leaf screens and platform adapters for cold links, setup, expiry, retry and recipient-bound taps. Native splash and reveal assets and timing are unchanged.
- **CP22**. Geographic links use the duplicate that supplied each country value. Tests cover missing and conflicting data, completion and deletion. Achievement and Passport rules remain intact. Account changes clear the camera even if the incoming account skips My World. Device appearance survives. A superseding terrain choice cancels stale work and tracks the loaded tier. Initialization, swaps and context recovery honor activity and visibility. Two recovery attempts precede the accessible list.
- **CP23**. Personal and shared moves require a returned matching ID and status. A confirmed shared write updates the visible item with the returned revision and visit data. Operation ownership prevents feedback crossing dismissal, reopening, deletion, account change or another status. Rejection frees pending state. Undo clears feedback. Closing surfaces become inert, drop unsafe snapshots, and the item sheet restores focus to the row or active status. Native inactivity settles CSS and Web Animations. No change to which statuses count as done.
- **CP24**. Location filtering is independent of device location permission. Selection spans matching pages and clears when the filter scope changes. Previewed PDF and formatted text exclude provider-resolved addresses and private fields by default. Creating or adding to a shared list uses a server-reviewed exact selection, current status meanings and explicit category mappings. A changed review must be reviewed again. Exact retries recover the committed receipt. See the [CP24 checklist](../cp24/ACCEPTANCE.md) for the test fixture and export provenance.
- **Server proposals**. 9b and 9d exclude historical mismatched editorial ownership and moderated records from eligible items, counts and detail. 9c restricts blocked pairs and grants authenticated execution of a self-only membership check required by row policies. The legacy rollback intentionally retains these privacy protections. If an older variant already exists, review an incremental change against the live definition.

## Original cumulative verification record

Apple silicon Mac, Node 24.18, npm 11.16, clean `npm ci`, local Chrome and Vitest 3.2.7. Use the committed lockfile. Browser acceptance serves `dist-demo` on loopback. Revalidation and native events there use controlled fixtures with real Chrome, React, Radix and WebGL. Live access control is tested separately below.

| Command or inspection | Result |
|---|---|
| `npm test -- --maxWorkers=2` | 1,609 tests passed in 97 files, no skips |
| `npm run typecheck` | Passed app, Node and test projects |
| `npm run lint` | 0 errors, 27 warnings including 23 Fast Refresh and 4 hook dependency warnings |
| `npm run build` and `npm run build:demo` | Both passed. Warnings include browser data age, ambiguous duration utility, Capacitor import chunking and large chunks |
| `npm run motion:check` | 54/54 including open, visible, closing and editing during a pending, revoked and restored membership check, keyboard dismissal, focus and native inactivity mid-push |
| `npm run globe:check` | 59/59 including inactive initialization, interrupted quality changes, inactive context recovery, remounts, accessibility and no-WebGL fallback |
| SQL | Full suite includes 9 release sequence tests and 31 guest DB tests on PGlite. Separately, `PG_BIN=… bash supabase/tests/guest-browsing/run.sh` passed 31/31 on disposable PostgreSQL 19.0, including rollback |
| `deno check --no-lock --no-config supabase/functions/*/index.ts` | Deno 2.9.9 checked all 13 entry points. No deployed invocation or provider credentials |
| Supabase HTTP | 77/77 on fresh `afqa-access7t`. All five services stopped, volumes removed and disposable VM released |

### Cumulative regression scope

Representative suites below are in [tests](../../../tests/). Physical cases are in the [single acceptance sheet](IPHONE_ACCEPTANCE.md).

| Coverage | Automated evidence | Still requires real-world proof |
|---|---|---|
| CP1–5 | removeTicketmaster, exploreMapFirst, listPresets, expandPresets, presetFields, mapSearch, quickSave, appleMapsClient and appleMapsPresentation | Old web compatibility, all 14 preset flows, real search, permissions and attribution |
| CP6–10 | achievements, privateFeedback.db, dailyNotificationsNoSchedule.db, sendPushDelivery, keepHiddenValues.db, securityHardening.db, socialAuth flows, accountSetup.gate, deleteAccount.handler | Owner/admin configuration, signed installs, provider linking, APNs, dedicated deletion accounts |
| CP11–15.1 | officialCollections.db, notesImport parser, plan and sheet, myPassport, surpriseViewItem, statusMeaning, visitDate, listingPhotos, compactEditor, sharedListsV2.db and sharedListParity | Upgrade continuity, legacy edits, interrupted conversion and photo cleanup on two devices |
| CP16, 17 and 19 | designSystem, guestBrowsing.db, guestFlows, homepage and live local HTTP | Dynamic Type, actual hosted schema exposure, public preview and VoiceOver |
| CP20–23 | nativeLoading, refreshCorrections, sessionRecovery, consolidatedRoutes, launchReveal, myWorld, globeCanvas, movePersonalItem and motionCorrections | Real iOS lifecycle timing, battery, peak memory, hardware haptics, gestures and focus |
| CP24 | cp24LocationSelection, cp24CopyReview, cp24SelectedSharedItems.db, Manhattan browser walkthrough and isolated PostgREST staging | Real native share sheet, VoiceOver, hard-to-reproduce changes across devices, older-client installation and update continuity |

Earlier passes exposed a test-only navigation typing issue, worker contention and timeouts, a test that assumed immediate cached Picks, a mock reset between cases and a focus check that allowed the document body. Fixed the tests and focus behavior, then repeated the suite with bounded workers. The added cold-load browser interruption initially fired again on every recovery. The harness now interrupts only the initial load and waits for each new context before triggering the next loss. Vitest also logged React Router future flags and a jsdom limitation for window.scrollTo in the guest cache test. Browser scroll checks passed. Screenshot generation and interactive design tools are outside the verification commands. External services, push delivery, device speed and OS behavior remain unverified.

Production bundle checks after building both modes must show the intended ref and zero files for the fixture/control pattern. The demo is a positive control.

```sh
rg -l 'dmlkjpjubneqhbqoxlct' dist/assets
markers='__qaActivity|__qaMembership|__afiyeatGlobe|afiyeat-demo-fail|afiyeat-demo-db-v1|demo-anon-key|Rooftop at The Vista|Little Goat Diner|cp23-motion-preview|cp22-globe-preview|__qaCp24Rename|cp24-restaurant-'
rg -l "$markers" dist-demo
if rg -l "$markers" dist; then exit 1; fi
```

**Memory estimate**. Chrome recorded 27.5 to 28.9 MB JavaScript heap across ten remounts after garbage collection. Chrome reported about 38 MiB of Standard textures and 72 MiB at High, then a return to Standard. For a conservative swap budget, count both complete tiers, 40 MiB for incoming decoded RGBA normal and elevation images (4096×2048 and 2048×1024) and 16 MiB for picking. That gives roughly 166 MiB for these components, double-counting shared textures. Driver allocations, extra decode copies, buffers, geometry and the rest of WKWebView are outside this estimate. Record physical peak and settled memory during swaps and repeated visits.

## Disposable Supabase

The Mac had no Docker executable on its path. A temporary isolated Lima VZ guest ran Docker and Supabase CLI 2.114.0 with no home mounts. Only the two loopback listeners were forwarded. The verification used Postgres 17.6.1.158, Auth v2.195.0, PostgREST v16.1, Storage v1.69.0 and Kong 2.8.1. The [local CLI guide](https://supabase.com/docs/guides/local-development/cli/getting-started) and [Data API privilege guide](https://supabase.com/docs/guides/api/securing-your-api) explain the stack and grant model.

**Evidence and limits**. The bootstrap used 83 repository migrations with the test harness's compatibility repairs for nine historical files. Outbound HTTP and scheduling were inert in private test schemas. The HTTP runner applied the 14 proposals from the release sequence once, including conditional 3c for coverage. Auth signups, tokens, API roles, RLS, object bytes and signatures were real. Only synthetic records were created. SQL prepares fixtures and controls state. All assertions about HTTP behavior use the live local APIs.

A fresh stack exposed missing inherited privileges. The bootstrap models legacy authenticated SELECT on `follows`, `profiles` and `restaurants` only, still under RLS. This assumption needs hosted confirmation. Do not copy fixture grants to production. The first run also exposed missing membership function execution and a test photo without an attachment record. Both were addressed before fresh reruns.

Tested signed-out access without anonymous Auth users, signed-in identity, disabled and dual opt-in visibility, field allowlists, raw tables, blocks, moderation, membership, list deletion, private uploads, downloads and signing, editorial ownership, publication, separate guest approval and unpublishing. A successful null RPC or empty row array is distinct from a denied request. The member comment thread closed on block. Both blocked and stale-revision updates returned successful empty arrays. A fresh V2 update returned the intended ID, status and an increased revision. A block denied new Storage signatures but an already issued URL still returned bytes. A repeat after 66 seconds failed for the 60-second signature. The 53-item test verifies a 50-row cap, negative offset clamping and disjoint pages. Search accepts 2–50 characters. Short, overlong and wildcard inputs are exercised. **The guest SQL has no per-client rate limiter.** Request bounds and Auth limits do not prevent repeated public queries. Before public exposure confirm gateway coverage of direct REST calls, thresholds, 429 behavior, monitoring and response ownership, or require an approved mitigation. No hosted load tests.

### Repeat safely

Use Node 24, the repository dependencies, a new isolated Docker daemon and the same CLI. Check `supabase start --help`, `status --help`, `stop --help`, container names, volumes and free TCP ports 58120–58122 first. Stop on any collision or uncertainty. Use a new empty working directory outside the repo. Never link it, run a reset, or copy a hosted environment. Use the following minimal `supabase/config.toml` there with a fresh unique ID matching `afqa-[a-z0-9]{6,20}`. Confirm the exact ID before starting.

```toml
project_id = "afqa-replace123"
[api]
port = 58121
schemas = ["public", "graphql_public"]
[db]
port = 58122
shadow_port = 58120
major_version = 17
[db.seed]
enabled = false
[studio]
enabled = false
[local_smtp]
enabled = false
[analytics]
enabled = false
[auth]
site_url = "http://127.0.0.1:58121"
enable_anonymous_sign_ins = false
[auth.email]
enable_confirmations = false
```

From the new directory, start only the required services. Keep status output private.

```sh
supabase start -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
docker ps --format '{{.Names}} {{.Ports}}'
supabase status -o env
```

Check every container suffix, DB owner, loopback listeners and every URL. API, REST, Auth and Storage must use `http://127.0.0.1:58121`. DB must use `postgres` on `127.0.0.1:58122/postgres`. In a dedicated shell export only the verified project ID as `QA_PROJECT`, API_URL as `SUPABASE_URL`, ANON_KEY as `SUPABASE_ANON_KEY` and DB_URL as `SUPABASE_DB_URL`. Do not evaluate the entire status output. From the repository run these once.

```sh
node supabase/tests/guest-browsing/bootstrap-local.mjs &&
node supabase/tests/guest-browsing/http-verify.mjs
```

The bootstrap checks emptiness. The runner checks a project marker. For additional synthetic checks on this exact completed stack use `http-verify.mjs --verify-only`. Never replay the entire sequence over its final state. If setup stopped halfway, investigate and use a new disposable instance. From the temporary directory, after confirming ownership and matching project ID again, discard only this new stack with `supabase stop --project-id "$QA_PROJECT" --no-backup`. Verify containers and volumes are gone and close the dedicated shell.

### CP24 isolated staging replay

The 16 December integration replay used a fresh local Supabase CLI 2.114.0 stack with synthetic data. The cumulative HTTP suite passed 77/77 and CP24 passed 12/12 on PostgreSQL 17.6 and PostgREST v16.1 with GoTrue sessions. Both concurrent clients were observed waiting inside PostgreSQL before the destination lock was released. The lost-response test drops the HTTP response after the create commits, then verifies a retry returns the same list. The legacy checks use the prior client's read projection and minimal-response writes. They preserve hidden values and existing visit history on old edits. Physical testing with the older app remains open.

The first run exposed an inherited privilege dependency on folders and restaurant row locks. The corrected proposal uses owner-scoped helpers in the private schema. The public RPCs still use caller permissions. The fresh replay verified the fix without new table grants, anonymous execution or REST exposure of the private schema.

After the cumulative HTTP suite succeeds on a fresh disposable stack, run `node supabase/tests/cp24/http-verify.mjs` in the same verified local environment. It requires the synthetic project marker and the cumulative schema before CP24. It applies the CP24 proposal once, checks access and older API requests through real PostgREST, and verifies concurrent adds and a dropped create response. Use `--verify-only` for another synthetic run on the same verified stack after the proposal is applied. Use a fresh disposable stack to repeat the migration path. See the [CP24 acceptance checklist](../cp24/ACCEPTANCE.md).

## Hosted sequence

**Future owner actions only.** The release order here supersedes the CP9 and CP10 plans. Use the [CP15 checklist](../cp15/PRODUCTION_CHECKLIST.md) for object-specific checks, rollback considerations and secret names. Use CP17 section 16 at its dependency point. Record approver, target, file hash, backup, before/after evidence and stop decision for each step. Never run the local bootstrap, HTTP fixtures, migration replay, `db push` or a reset on hosted data.

### Read-only review first

1. In the existing Lovable Cloud dashboard, confirm the project reference and API origin are exactly `dmlkjpjubneqhbqoxlct` and `https://dmlkjpjubneqhbqoxlct.supabase.co`. Stop on mismatch, missing owner access or an unclear environment. Never substitute another hosted project.
2. After approval use the owner's SQL editor for [CP15 sections 1–15](../cp15/PREFLIGHT_READONLY.sql) unchanged inside its read-only transaction. Record only sanitized catalog results and counts. If anything fails, stop and identify the missing assumption. Verify 12 recorded Drizzle hashes, unexplained versions, Supabase history and the existing Lists V2 0006–0011 mirrors. Never replay the mirrors. Inventory cron, API roles and default grants, private tables, mismatched owners, hidden fields, Storage policies, device counts, secret names, Apple data provenance, status semantics and shared V2 coverage.
3. Review these additional aggregate checks in the same approved environment. Compare results with the actual RLS policies. Missing grants, unexpected anon exposure or mismatched ownership require a reviewed decision. Never auto-grant, delete or reassign records.

```sql
begin read only;
set local statement_timeout = '30s';
select c.relname, c.relrowsecurity,
       has_table_privilege('authenticated', c.oid, 'select') as member_select,
       has_table_privilege('anon', c.oid, 'select') as anon_select
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in
  ('profiles','follows','restaurants','shared_lists','shared_list_items','shared_list_item_comments');
select has_function_privilege('authenticated','public.is_shared_list_member(uuid,uuid)','execute') as member_exec,
       has_function_privilege('anon','public.is_shared_list_member(uuid,uuid)','execute') as anon_exec;
select count(*) as mismatched_items from public.custom_list_items i
join public.custom_lists l on l.id = i.list_id where i.user_id is distinct from l.user_id;
rollback;
```

4. Verify dashboard exposed schemas, Auth anonymous sign-ins disabled, API rate controls, private Storage buckets and function JWT settings. Read configured names only. Compare each existing function, policy and trigger against the candidate definition. Existence alone cannot establish equivalence. Return to PM before any change.

### Backup and gated SQL

Obtain a dated, encrypted, access-controlled backup covering application and Auth data, schemas, functions, policies, grants, migration records and Storage metadata. Back up actual bucket bytes separately and retain the prior deploy artifacts and configuration inventory securely. Record recovery owner, restore point and checksums. Prove a restore in an isolated, authorized local environment with outbound services disabled. Compare preflight counts for users, restaurants, lists, items, owner values, shared rows, photos and bucket sizes. Verify sample file checksums and access boundaries. A dump listing alone is insufficient. Follow the CP15 retention window and applicable data policy.

Approve each missing step separately, in order. Use the pinned files in [db/proposals](../../../db/proposals/). Verify that step and rerun applicable sections 4, 10, 11 and 15 before advancing. Stop on drift, unexpected access, changed counts or broken legacy clients. Repeating one file immediately in isolation does not make the whole chain replayable. Later policies supersede earlier definitions. After user writes, prefer approved forward fixes. Rollbacks can destroy values, feedback, consent, approvals, customization or photos.

| Step | File or action | Gate |
|---|---|---|
| 3a | `keep_hidden_item_values.sql` | Before any 1.1 installation. Prove hidden values survive old web and app edits |
| 3b | `security_hardening_cp9.sql` | Review owner mismatches and blocked pairs. Never replay after the later policy replacements |
| 3c | `security_conditional_restaurants_signed_out.sql` | Only if preflight 4a shows signed-out restaurant reads |
| 4 | `my_restaurants_cuisine.sql` | Existing restaurants and owner-only cuisine survive |
| 5a, 5b | `private_feedback.sql`, then separate owner-admin verification or approved assignment | Insert-only submission, no ordinary reads, verify admin count |
| 6a, 6b | `daily_notifications_without_schedule.sql`, then separately review removal of identified legacy engagement jobs | Consent defaults off. No new schedules or global sender. Verify before/after job names |
| 7a → 7b → 7c | Under `social_sign_in/`, apply `social_sign_in_account_safety.sql`, `apple_account_events.sql`, `session_liveness.sql` individually | Check setup readiness, event handling and session liveness before provider enablement |
| 8 | `apple_maps_cache_access.sql` | Verify visibility and cache denial before 11e |
| 9 | `passport_projection_cp10.sql` | Public counts only. Private stamps protected |
| 9b | `official_collections.sql` | Verify owner-only drafts and editorial item ownership. No publication |
| 9c | `shared_lists_v2.sql` | Verify legacy status mapping, undated edits, fixed membership, block rules, self-only helper, private photo policies and cleanup queue |
| 16 before 9d | [CP17 preflight](../cp17/PREFLIGHT_READONLY.sql) only after 9b and 9c | Check all dependencies and prior state. Confirm `afiyeat_guest` excluded from the Data API in 16c and dashboard |
| 9d | `guest_browsing.sql` | Run [CP17 postcheck](../cp17/POSTCHECK_READONLY.sql) immediately. Expect 11 public functions, 3 columns, six guest readers, protected settings, opt-ins and approvals initially zero and restricted share previews |
| 9e | `cp24_selected_shared_items.sql` | After 9c and the cumulative baseline. Confirm the private receipt schema is outside the Data API, RPCs are member-scoped, stale reviews are rejected, and old list reads and edits still work |

**Compatibility**. Before 9d the previous preview RPC can still answer. After 9d signed-out list links require both owner switches and eligibility. Place links need sign-in. Public recipes remain readable. Communicate this change. Keep existing shared lists usable by old clients, including legacy visit dates and hidden values. Verify the current website independently. Do not retire `search-events` or its Ticketmaster key while older clients depend on it.

### Secrets, Edge Functions and identity

1. **10**. Use the CP15 §10 names-only inventory. Verify Apple Maps, APNs, push secrets including the database counterpart, Apple token revocation credentials and Ticketmaster through owner controls. Keep values out of logs and chat. Preserve previous versions for rollback.
2. **11**. Individually approve deployments from the reviewed SHA. An order satisfying dependencies is `send-push` (11a after 6a), `apple-account-events` (11c after 7b), `apple-maps` (11e after 8), `shared-photo-cleanup` (11f after 9c), then `delete-account` (11b after 7a, 9c and working 11f). Leave 11d `search-events` unchanged. Verify each auth boundary separately. Apple events verifies signed Apple payloads without a user JWT. Confirm committed cleanup and interrupted uploads in isolation before enabling deletion. Never sweep real objects as a smoke test.
3. **12 and 14**. Keep schedules off. Confirm `com.afiyeat.app`, team, key ID, capabilities, consent and device ownership. Xcode development uses sandbox APNs. TestFlight distribution must carry production entitlements and `APNS_ENV=production`. Only with separate authorization test one synthetic account with exactly one registered device. Check global opt-out, engagement opt-in, sign-out and recipient changes. No broadcast.
4. **13**. Follow [provider setup](../cp10/OWNER_SETUP_CHECKLIST.md) for owner controls. Verify Apple App ID `com.afiyeat.app`, Services ID `com.afiyeat.web`, associated domains, relay sender and key renewal within six months. Configure the Apple events endpoint at the approved origin plus `/functions/v1/apple-account-events` only after 11c. Verify both providers' callback at the approved origin plus `/auth/v1/callback`. Google uses `openid email profile` and named test users until verified. Allow `com.afiyeat.app://auth/callback`, `https://afiyeat.com/auth-callback.html` and `https://www.afiyeat.com/auth-callback.html`. Confirm manual linking, provider settings and the 7a readiness probe. Verify email continuity, setup, duplicate account protection and Apple revocation.
5. **15**. Repeat read-only checks, compare baseline counts, review differences with PM and attach sanitized evidence. Review live provider behavior only under the separate test authorization.

## Content and distribution blockers

- **Apple Maps**. Keep `APPLE_PLACE_CACHE_HOURS` unset (zero), persistent cache inaccessible, lookup visibility enforced and app details memory-only per signed-in account for at most 15 minutes and 500 places. Confirm eviction on sign-out. Review IDs separately from names, coordinates and addresses. Audit legacy data by provenance before deciding any retention changes. Verify attribution and compact maps on the device against the [retention plan](../cp15/APPLE_MAPS_RETENTION_PLAN.md) and [applicable Apple agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/). Owner licensing confirmation remains open.
- **Fonts and geography**. Host Grotesk and Poppins are bundled locally. The candidate carries both package copyright and SIL OFL 1.1 notices in [public/licenses](../../../public/licenses/). Keep them in the shipped bundle. The [globe inventory](../cp22/GLOBE_DATA.md) records public-domain [NOAA ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model) surface data and [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) v5.1.2. Preserve source versions, checksums and [NOAA citation](https://doi.org/10.25921/fd45-gt74). No Apple tiles feed the globe.
- **Privacy and Terms**. Both pages display December 8, 2026. The acceptance constants in `src/lib/socialAuth/config.ts` still say October 7. Reconcile effective versions and re-consent requirements before onboarding. The policy's general link and blocking statements need the actual dual opt-in rule, private and moderated exceptions, signed-in place links, public recipes and limits of account blocking for anonymous public readers. Review short-lived bearer links, shared contributions and deletion retention. Legal wording and historical consent records were left unchanged.
- **Public preview**. The Open Graph and Twitter tags in `index.html` reference the same externally hosted 1024×538 WebP. Visual inspection showed tea, simit and a ferry illustration without an app identifier. Confirm artwork rights, branding, long-term host control and actual social crawler previews before publishing. No public asset was replaced.
- **Listing**. [App Store metadata](../../APP_STORE_METADATA.md) mixes 1.0 headings with 1.1 and a previous build. Reconcile the actual version and unique build, supported features, age rating, privacy labels, support and deletion URLs, review credentials, permissions and SDK privacy manifests. Use current device screenshots and authorized content. Omit Picks claims until real content exists. Replace the provisional Apple sign-in mark with approved artwork or the system button. Review the [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/). No distribution readiness is implied.

## Isolated native preparation

**Unsigned local build.** Xcode 26.6 (17F113), Capacitor iOS 8.4.1 with Swift Package Manager, deployment target 15.0, team A7V4PN4DWK, bundle `com.afiyeat.app`, marketing version 1.1. The repository build 2026121001 and local build 2026121501 are already used. Use a higher, locally unused integer for this unsigned build. Before signing for distribution, confirm the number is also available in App Store Connect. Do not reuse the CP15.1 preparation script defaults or checkout.

For the authorized local build use a fresh Terminal session with the exact 40-character integrated SHA in `APPROVED_SHA` and the reserved integer in `NEW_BUILD`. The handoff SHA pins this document and its code together. Fail closed if either value is missing. These commands are for Bash on the Mac.

```bash
set -euo pipefail
[[ "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$NEW_BUILD" =~ ^[1-9][0-9]*$ ]] && (( NEW_BUILD > 2026121501 )) || exit 1
dest="$HOME/AfiyeatTrial/cumulative-${APPROVED_SHA:0:12}-$NEW_BUILD"
[[ ! -e "$dest" ]] || exit 1
git clone --single-branch --branch release/consolidated-qa --no-checkout https://github.com/cavigidor/afiyeat.git "$dest"
cd "$dest"
git switch --detach "$APPROVED_SHA"
[[ "$(git rev-parse HEAD)" == "$APPROVED_SHA" ]]
git merge-base --is-ancestor b706c3fa8628460b5caffa4a9bda5e227ff53991 HEAD
git merge-base --is-ancestor HEAD origin/release/consolidated-qa
xcodebuild -version
node -v
npm ci
npm run build
grep -rq 'dmlkjpjubneqhbqoxlct' dist
if grep -rEq 'demo\.afiyeat\.invalid|__qaMembership|__qaActivity|afiyeat-demo-fail|__afiyeatGlobe|afiyeat-demo-db-v1|__qaCp24Rename|cp24-restaurant-' dist; then exit 1; fi
./node_modules/.bin/cap sync ios
pbx=ios/App/App.xcodeproj/project.pbxproj
[[ "$(grep -c 'CURRENT_PROJECT_VERSION = 2026121001;' "$pbx")" -eq 2 ]]
sed -i '' "s/CURRENT_PROJECT_VERSION = 2026121001;/CURRENT_PROJECT_VERSION = $NEW_BUILD;/g" "$pbx"
[[ "$(grep -c "CURRENT_PROJECT_VERSION = $NEW_BUILD;" "$pbx")" -eq 2 ]]
git diff --stat
bash scripts/release/verify-native.sh
open "$PWD/ios/App/App.xcodeproj"
```

The verification script checks the copied production assets and invokes `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData CODE_SIGNING_ALLOWED=NO build`. Inspect the build log, signing and both version fields. Keep the build number change in this isolated checkout and record its diff. Opening the project ends preparation. **Do not press Run or Archive.**

Installation needs separate approval, confirmed 3a protection, and verified CP24 compatibility on the intended backend. The CP24 collaboration actions require 9c and 9e. Complete [physical iPhone acceptance](IPHONE_ACCEPTANCE.md), including real provider and MapKit flows, revalidation, device memory, accessibility and upgrade continuity. Require PM review before a distribution archive or upload. TestFlight requires a unique signed archive, validated entitlements, consent and production APNs checks under specific authorization. Resolve defects, distribution-only tests, policy and listing gates before requesting separate submission approval.
