# Afiyeat 1.1 dependency security gate

**16 December 2026.** Review branch based on `213084cc712857f5f11fcd5bfd01219f1719a6c1` (PR #28), preserving CP1–17 and CP19–24. CP18 remains deferred. This is not a production deployment or authorization to install a device build.

## Changes and reasoning

- Pin Capacitor iOS, core and CLI to 8.4.3, a vendor-listed patched version for [GHSA-rvm3-566m-v7fv](https://github.com/ionic-team/capacitor/security/advisories/GHSA-rvm3-566m-v7fv). The old 8.4.1 native framework is affected even without an enabled HTTP plugin. Capacitor sync generated the exact 8.4.3 Swift dependency. The replacement pin is the upstream 8.4.3 tag revision `89e0d8ec2321025f549ddb19259a717467943b97`, verified by Git; retain every other previously selected Swift package. The lock uses supported version-2 format until Xcode regenerates its version-3 origin hash. Native resolution and compilation have not been run here.
- Pin cross-spawn 7.1.1 (build process / Windows command risk), React Router 7.18.8, Zod 4.6.6, and the compatible React Hook Form resolver 5.2.2. Upgrade affected transitive packages within existing requested versions, including DOMPurify, PostCSS, nanoid and source-map-js. Preserve pre-v7 synchronous route commits so CP23 motion owns navigation timing; remove obsolete v6 future flags from test routers. Extract existing form schemas without changing their rules and exercise valid and invalid sign-in, signup, reset and profile inputs through the actual resolver.
- Move the Tailwind-only animation plugin to dev dependencies; it is imported by the Tailwind configuration, never by app runtime code. Update Vite 6.4.6, Vitest 4.1.12 and Puppeteer 26.2.0 to address tooling advisories. The dev server now binds loopback by default; passing an explicit trusted host is required for remote previews. Unit and PGlite tests have synthetic backend settings. Supply a jsdom matchMedia default (overridable by tests) and type the existing Apple JS mocks for Vitest 4. No regression test has been removed.
- Regenerate Bun's stale lock from npm's reviewed lock, and verify frozen-lockfile acceptance. Use `npm ci` for the native workflow.

## Audit evidence

Node 24.24 and npm 11.21.3, npm advisory snapshot on Dec 16.

| Graph | Previous | Patched |
| --- | --- | --- |
| `npm audit --omit=dev` | 2 critical, 12 high, 2 moderate | 0 |
| `npm audit` | included critical toolchain findings | 0 critical, 1 high, 13 moderate |

Bun 1.4.5 also reported an empty production advisory result (exit 0).

The remaining high finding is `tar` 7.5.24, a CLI dependency. The Capacitor CLI extraction sites reviewed process packaged platform templates, not restaurant uploads or user-selected archives. This is build-time exposure, not a verified app runtime path. Avoid downloading/extracting arbitrary templates or untrusted archives in the release workflow. The patched major is outside the existing CLI dependency range; do not force it without CLI/native compatibility verification. The moderate findings are in ESLint, Drizzle tooling, esbuild and Tailwind/Sucrase/glob-related development dependencies. These are not evidence of shipped app vulnerabilities. Use an isolated trusted build checkout, local-only preview servers and synthetic fixtures, and track the remaining tooling advisories. Audit counts do not prove absence of all vulnerabilities.

## Verification in the Linux review checkout

- Clean npm install; both npm and Bun production audits clean. Frozen Bun lock validated.
- Vitest: 101 files, 1,648 tests, zero skipped; includes the four added form resolver cases. The final explicit router transition setting was then checked by the focused route, form and Apple-web tests (16/16), along with browser motion.
- Final typecheck, lint (0 errors, 27 existing warnings), production-mode build, demo build and Capacitor sync passed. The final production-mode JS was inspected with an explicitly synthetic API endpoint, no hosted project reference, and without the tested CP23/CP24 demo controls.
- Chromium motion acceptance: 54/54. The original v7 transition default changed immediate-navigation timing; explicitly retaining synchronous route commits restored the tab and back animations, and the full rerun passed.
- Chromium globe acceptance: 59/59, including camera preservation, texture cleanup, inactivity and reduced motion. The CP24 local-only walkthrough passed: Manhattan 25 → 22, PDF/text, shared list creation, duplicate-safe add, stale review and revoked membership handling, source preservation and responsive/dark mode. The disposable Chromium browser was used for all these checks; not physical iOS memory evidence.
- Actual Supabase HTTP, native compile, Apple provider callbacks and physical iPhone acceptance have not been rerun in Linux. The merged candidate's isolated 89/89 HTTP checks remain historical evidence; no SQL changed in this patch.

## Release boundary

Do not install prior build 2026121601. On the Mac, check out the reviewed security commit in a fresh directory, run `npm ci`, rerun audit, typecheck, lint, tests, builds and browser acceptance. Run actual isolated Supabase verification with synthetic accounts only if backend/client behavior requires revalidation. Run `npx cap sync ios`, resolve Swift packages through Xcode, confirm 8.4.3 with the verified tag and preserve the other selected revisions. Commit the Xcode-generated resolved lock if changed. Compile a new unsigned candidate using a unique build number. The checked synthetic build here is not installable against any hosted project. Native source/link inspection, physical iPhone acceptance and the intended hosted backend compatibility are separate gates. Before installation, verify 3a hidden-field preservation and 9c/9e compatibility on the intended backend; before production rollout, close the recovery and containment gates in RELEASE_READINESS.md. No production writes, migrations, deploys, or device installs.
