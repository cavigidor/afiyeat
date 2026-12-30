# Draft: Lovable support request (NOT SENT — send only after the owner approves this text)

**Channel:** lovable.dev/support. Sign in as the project owner and use the support form. The support AI answers first; ask for a human if it doesn't resolve this. Fallback if the dashboard is unreachable: support@lovable.dev, from the registered account email.

**Subject:** Every GitHub push shows "Build unsuccessful" since 21 Dec, but Lovable-initiated builds succeed

---

Hello,

Since 21 December 2026 (UTC), every commit that syncs into my project from GitHub shows "Build unsuccessful / Preview is out of date". The **Details** button doesn't open any error, so I can't tell what is failing. Could you look at the build logs for these commits and tell me the cause?

- **Project:** Afiyeat, `3d2b4736-54fe-4bd3-9ad7-5de7fdca9ad2`
- **Repository:** `cavigidor/afiyeat`, branch `main`, two-way GitHub sync
- **Affected commits** (all "Pushed from GitHub", all "Build unsuccessful"):
  - 21 Dec: `Sync package-lock.json with package.json after Lovable's f86ce403`, and the merge of PR #39
  - 22 Dec: the merge of PR #32 (`bc7a4f3`) and its branch commit
  - 22 Dec: the merge of PR #33 (`8c6effa`) and its branch commit
  - 23 Dec: the merge of PR #34 (`33854e4`) and its branch commit
- **Builds that succeed:** versions created by chat requests in Lovable on the same code, such as the Edge Function deployments on 22 Dec at 2:42 PM, 3:00 PM and 7:44 PM. The preview currently renders.
- **When it started:** the first failure follows Lovable's own commit `f86ce40` (21 Dec 03:36 UTC, "Deployed apple-maps Edge Function"). That commit:
  - added `@lovable.dev/vite-plugin-dev-server-bridge` and `@lovable.dev/vite-plugin-hmr-gate` to `devDependencies` (`package.json` and `bun.lock`);
  - did not register them in `vite.config.ts`.

  On 20 Dec, Lovable's chat described these changes as sandbox tooling.
- **What I checked outside Lovable,** on a fresh clone of `main`:
  - `npm ci`, `vite build` and `vite build --mode development` all succeed;
  - `bun.lock` and `package.json` agree.

**Questions:**
1. What error do the push-triggered builds hit?
2. Does the preview now require those two plugins to be registered in `vite.config.ts`? If so, what exact configuration do you recommend for a plain Vite + React project?
3. Can the failed builds be retried after a fix, without publishing?

Please don't change the project, publish it or run any database or security changes from this ticket. I'll apply any fix through GitHub myself.

Thank you.
