# Afiyeat 1.1 dependency security gate

**16 December 2026.** Review branch based on `213084cc712857f5f11fcd5bfd01219f1719a6c1` (PR #28), preserving CP1–17 and CP19–24. CP18 remains deferred. This is not a production deployment or authorization to install a device build.

## Changes and reasoning

- Pin Capacitor iOS, core and CLI to 8.4.3, a vendor-listed patched version for [GHSA-rvm3-566m-v7fv](https://github.com/ionic-team/capacitor/security/advisories/GHSA-rvm3-566m-v7fv). The old 8.4.1 native framework is affected even without an enabled HTTP plugin. Capacitor sync generated the exact 8.4.3 Swift dependency, and Xcode resolved it on the Mac at upstream tag revision `89e0d8ec2321025f549ddb19259a717467943b97`.
- Pin cross-spawn 7.1.1 (build process / Windows command risk), React Router 7.18.8, Zod 4.6.6, and the compatible React Hook Form resolver 5.2.2. Upgrade affected transitive packages within existing requested versions, including DOMPurify, PostCSS, nanoid and source-map-js. Preserve pre-v7 synchronous route commits so CP23 motion owns navigation timing; remove obsolete v6 future flags from test routers. Extract existing form schemas without changing their rules and exercise valid and invalid sign-in, signup, reset and profile inputs through the actual resolver.
- Move the Tailwind-only animation plugin to dev dependencies; it is imported by the Tailwind configuration, never by app runtime code. Update Vite 6.4.6, Vitest 4.1.12 and Puppeteer 26.2.0 to address tooling advisories. The dev server now binds loopback by default; passing an explicit trusted host is required for remote previews. Unit and PGlite tests have synthetic backend settings. Supply a jsdom matchMedia default (overridable by tests) and type the existing Apple JS mocks for Vitest 4. No regression test has been removed.
- Regenerate Bun's stale lock from npm's reviewed lock, and verify frozen-lockfile acceptance. Use `npm ci` for the native workflow.

## Audit evidence

Dec 16 npm advisory snapshot. The Linux review used Node 24.24 and npm 11.21.3. The Mac check used Node 24.18.0 and npm 11.16.0 and reproduced the patched counts.

| Graph | Previous | Patched |
| --- | --- | --- |
| `npm audit --omit=dev` | 2 critical, 12 high, 2 moderate | 0 |
| `npm audit` | included critical toolchain findings | 0 critical, 1 high, 13 moderate |

Bun 1.4.5 reported an empty production advisory result (exit 0) in both environments. A frozen-lockfile check passed on the Mac.

The remaining high finding is `tar` 7.5.24, a Capacitor CLI dependency. The reviewed extraction sites process packaged platform templates during builds. The fix in 8.0.2 is outside the CLI's `^7.5.3` range. Keep this dependency under review for an upstream CLI update and use trusted templates in the release workflow. [Advisory](https://github.com/advisories/GHSA-7c32-79xj-j3jp)

The moderate findings in the development dependency graph involve ESLint's matching dependencies, Drizzle's esbuild loader, and Tailwind/Sucrase and related glob dependencies. The flagged esbuild 0.18.20 is under Drizzle's older loader. The Vite build uses esbuild 0.25.12. The local verification used loopback preview servers and synthetic fixtures.

## Verification in the Linux review checkout

- Clean npm install; both npm and Bun production audits clean. Frozen Bun lock validated.
- Vitest: 101 files, 1,648 tests, zero skipped; includes the four added form resolver cases. The final explicit router transition setting was then checked by the focused route, form and Apple-web tests (16/16), along with browser motion.
- Final typecheck, lint (0 errors, 27 existing warnings), production-mode build, demo build and Capacitor sync passed. The final production-mode JS was inspected with an explicitly synthetic API endpoint, no hosted project reference, and without the tested CP23/CP24 demo controls.
- Chromium motion acceptance: 54/54. The original v7 transition default changed immediate-navigation timing; explicitly retaining synchronous route commits restored the tab and back animations, and the full rerun passed.
- Chromium globe acceptance: 59/59, including camera preservation, texture cleanup, inactivity and reduced motion. The CP24 local-only walkthrough passed: Manhattan 25 → 22, PDF/text, shared list creation, duplicate-safe add, stale review and revoked membership handling, source preservation and responsive/dark mode. The disposable Chromium browser was used for all these checks; not physical iOS memory evidence.
- Actual Supabase HTTP, native compile, Apple provider callbacks and physical iPhone acceptance have not been rerun in Linux. The merged candidate's isolated 89/89 HTTP checks remain historical evidence; no SQL changed in this patch.

## Verification in the Mac checkout

- Clean `npm ci`, typecheck, lint (0 errors, 27 warnings), production and demo builds, and Capacitor sync passed. The full suite passed 1,648 tests across 101 files. The focused isolated rerun passed all 83 tests for the release sequence, hidden-field preservation, shared lists, CP24, session and sign-in safety, and form validation.
- Chromium motion passed 54/54 and globe acceptance passed 59/59. The CP24 walkthrough passed the Manhattan 25 → 22 selection, formatted PDF and text, exact list creation, duplicate-safe addition, stale review, revoked membership, and responsive and dark mode cases.
- Xcode 26.6 generated the version-3 `Package.resolved` with its origin hash. It resolved Capacitor Swift 8.4.3 at the upstream revision above, with the existing camera library 1.0.4 and geolocation library 2.1.1 pins. Xcode dropped four unused entries from the previous lockfile. The resolved Capacitor and Cordova XCFrameworks come from the vendor's 8.4.3 release.
- The security patch leaves backend SQL and the resolved Supabase client packages unchanged from the merged CP24 release. The Mac rerun covers isolated database and local application behavior. The 89 hosted HTTP checks remain evidence from the earlier isolated staging run.

## CP27 addition: fflate (18 December 2026)

CP27 adds [`fflate`](https://github.com/101arrowz/fflate) 0.8.3 as a direct runtime dependency. Afiyeat already shipped this exact version transitively through jsPDF. It has no dependencies of its own and is MIT-licensed. CP27 uses only its streaming `Inflate`; Afiyeat's own bounded reader (`src/lib/googleMaps/zipReader.ts`) handles the archive structure. The declaration is consistent in `package.json`, `package-lock.json` and `bun.lock` (the only `bun.lock` change is that one line).

| Check (Linux, Node 24, npm 11, Bun 1.4.4) | Result |
| --- | --- |
| Clean `npm ci` from the committed lock | Passed. `npm ls fflate` shows one deduplicated 0.8.3, shared with jsPDF and @types/three |
| `bun install --frozen-lockfile` from `package.json` + `bun.lock` alone | Passed |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npm audit` (all) | 0 critical, 1 high (`tar`, Capacitor CLI), 13 moderate. These are the same development-only findings as above; CP27 added none |

## Release boundary

The Mac checkout uses local build number `2026121602` for the unsigned replacement. Keep the prior build `2026121601` on hold. See [PR #29](https://github.com/cavigidor/afiyeat/pull/29) for native compile evidence.

Installation remains on hold pending 3a hidden-field preservation and 9c/9e shared-list compatibility on the intended backend. Real Apple provider callbacks and physical iPhone acceptance remain open. Production rollout also needs the separate recovery and containment gates in [release readiness](RELEASE_READINESS.md).
