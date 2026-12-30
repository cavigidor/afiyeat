# Public website rollout (CP16/CP19 and the 29 Dec copy pass): prepared, NOT published

**Updated 29 Dec 2026, evening:** a separate rollout candidate branch was added, the Lovable support request was drafted, and the founder note and Terms/Privacy were resolved. The new sections come first.

## Rollout candidate: `release/1.1-web-rollout`

This branch is `release/1.1-cp26.2` merged with `main`. A merge into `main` would fast-forward. Nothing is merged, deployed or published.

- **Backend left exactly as on `main`:**
  - **Identical to `main`:**
    - `supabase/functions` and `supabase/config.toml`, so no function is added, changed or re-configured;
    - `drizzle/` (Lovable's migration journal) and `.lovable/`;
    - the generated Supabase client and types. These are Lovable's production-generated `types.ts` from after step 11a, and the app typechecks against them.
  - **Nothing under `supabase/` or `drizzle/` is deleted.**
  - **`supabase/migrations` gains only six recorded copies** of migrations already applied in production (drizzle 0006–0011). Each is the same SQL apart from blank lines and whitespace. This follows the existing 0001/0004/0005 convention. Lovable doesn't apply synced migration files by itself.
  - **Held back on the release branch for their own approvals:**
    - `apple-account-events` (step 11c);
    - `classify-geography` (the CP26 proposal; the AI fallback is off);
    - their config block and test.
- **Kept from `main`:** Lovable's two dev-server plugins (`package.json`, locks from the public npm registry).
- **Check before any merge:** `bash scripts/release/check-web-rollout.sh`, which is read-only.
- **Database objects the 1.1 frontend needs:** all already applied (Path A 3a–11a). Apple and Google sign-in stay off, so their buttons stay hidden.
- **Security restrictions:** the merge doesn't touch the database. Re-check the 14 `sandbox_exec` restrictions after Lovable syncs the merge, and again after Publish.
- **Checks:** typecheck, lint (0 errors), full suite, build and build:demo all pass.

## Lovable support

The request is drafted in `LOVABLE_SUPPORT_REQUEST.md` and **not sent**. It goes to lovable.dev/support once the owner approves the text. No speculative change to `main` (such as registering the plugins) until support answers.

## Founder's About note

Removing it isn't necessary. The issue was length and its food-only framing, not that it exists. Options, for the owner to choose:

1. **Keep it, shortened,** as the About tab on sign-in. Suggested text, in the founder's voice:
   > In Turkish, people say "Afiyet olsun" at the start or end of a meal. It is the Turkish bon appétit, but it literally means "may it be health": a wish that what you enjoy is good for you.
   >
   > I built Afiyeat because I'm indecisive, and I trust my friends' favorites more than strangers' reviews. It started with restaurants and recipes and now covers the places, books, shows and trips that make everyday life better.
   >
   > So dive in, explore, and afiyet olsun!
2. **Move it to a short About page** linked from the footer. Sign-in then stays two tabs.
3. **Leave it removed,** as in the current branches.

The original full text is in `e241628:src/pages/Auth.tsx`.


## Where things stand (29 Dec 2026)

| Layer | State |
|---|---|
| **Live afiyeat.com** | The old site from `main` (`ee662a9`). The title is "Afiyeat — Restaurant Tracker & Recipe App" and the hero reads "Your food journey, all in one place". It still has the red theme and the old social image (Istanbul tea and simit illustration). |
| **CP16 design system, CP19 homepage, this copy pass** | Only on `release/1.1-cp26.2` (draft PR #40), **not** on `main`. Lovable publishes from `main`, so none of it is live. |
| **Lovable preview** | It renders `main` (the old homepage). All 8 GitHub pushes since 21 Dec show "Build unsuccessful" (see below). |

## What this pass changed (on the release branch)

- **Homepage** (CP19 layout, unchanged otherwise):
  - The 14 presets are reordered so interests and travel lead (Movies, Shows, Books, Travel…) and tastings close (Drinks, Coffee Beans, Wines, Beers). The order is derived from each preset's layout (`presetsForHomepage`), so a new preset still appears automatically.
  - The app's own preset order is unchanged.
- **Metadata** (`index.html`, homepage SEO):
  - The description is lifestyle-first and no longer leads with restaurants, and "Browse Afiyeat Picks free" is dropped.
  - The keywords are reordered.
  - The JSON-LD feature list no longer lists "Recipes" and now lists "My Passport".
- **Link previews:**
  - The social image was the old illustration, hosted on Lovable's upload store. It is replaced with a self-hosted `public/og-image.png` (1200×630): the approved logo, the wordmark and "Make more out of your everyday life." in Host Grotesk on paper.
  - Added `og:site_name`, image size and alt text.
- **Sign-in page:**
  - Removed the **About** tab. That was the founder's note ("Afiyet olsun…", dining out, food journey, recipes); it stays in git history (`e241628:src/pages/Auth.tsx`) if you want it back somewhere else.
  - The subtitle is now "Discover new favorites. Keep track of what you love."
  - The username placeholder `foodlover123` is now `yourname`.
  - The SEO description is neutral.
  - The gradient background is removed (CP16: no gradients).
- **`public/llms.txt`:** rewritten. It no longer describes Afiyeat as a "restaurant tracker and recipe sharing app". It doesn't advertise `/picks` while the guest-browsing go-live controls are open (release blocker).
- **Regression test:** `tests/publicWebsiteCopy.test.tsx`, 10 tests. It checks:
  - no food-only marketing in public sources;
  - lifestyle-first metadata, consistent across tags;
  - the self-hosted 1200×630 image;
  - sign-in with two tabs and no gradient;
  - every preset on the homepage, not food-first.
- **Checked against the guides** (`docs/design/cp16/DESIGN_SYSTEM.md`, CP19 brief):
  - concise copy;
  - lifestyle positioning;
  - forest green for primary actions (sage in dark mode);
  - Host Grotesk, with Poppins only for the wordmark and auth;
  - flat surfaces;
  - every preset represented.

  Screenshots at 390 and 1440 px, light and dark, showed no horizontal overflow and no page errors.

## Left as is, needs your decision

- **Privacy Policy wording:** done on the branches, together with the Terms version reconciliation (`db/proposals/social_sign_in/terms_privacy_versions_2026_12.sql`, not applied).
  - The first sentence now describes a general lifestyle app.
  - The page is dated December 30, 2026; Terms stay December 8, 2026.
  - The app and the backend proposal both use 2026-12-08 for Terms and 2026-12-30 for Privacy.
- **Logo:** the tea and simit illustration was kept as approved in CP16 ("original logo and wordmark").
- **In-app names:** "Foodie" badges and "Local Foodie" Passport tiers are in-app achievement names, not website marketing.
- **Sign In / Sign Up tabs:** they are 40 pt tall, a CP16 hit-area exception that predates this pass.

## Lovable preview build failure: findings

- **Facts:**
  - Every "Pushed from GitHub" card since 21 Dec shows "Build unsuccessful / Preview is out of date": #39, #32, #33 and #34, and their branch commits.
  - Lovable's own chat-triggered versions built and previewed fine, on the same code.
  - There is no error text anywhere in the UI. **Details** opens nothing, and GitHub has no commit statuses.
- **The code builds cleanly from a fresh clone of `main`:**
  - `npm ci`, `vite build` and `vite build --mode development` all pass.
  - `bun.lock` matches `package.json`: no missing or mismatched top-level dependency.
- **The failures start right after Lovable's own commit `f86ce40`** (21 Dec 03:36 UTC).
  - That commit added two sandbox-only dev plugins (`@lovable.dev/vite-plugin-hmr-gate`, `@lovable.dev/vite-plugin-dev-server-bridge`) to `package.json` and `bun.lock`. On 20 Dec, Lovable described these as "sandbox tooling".
  - `vite.config.ts` doesn't register them.
  - The hmr-gate plugin is how Lovable's control plane learns that a batch of file writes has finished (`GET /__hmr_gate`, `POST /__hmr_flush`).
  - A GitHub sync is a write batch; a "deploy only, change nothing" chat request isn't. This would explain why only pushes fail. **This is a hypothesis, not confirmed.**
- **Not done** (each changes `main` or the project):
  - registering the two plugins in `vite.config.ts` (they are inert in production builds);
  - asking Lovable support with the facts above.

  Either should precede publishing. A push to `main` needs merge approval.

## Rollout steps (each needs your approval)

1. **Review the screenshots** of the proposed homepage, phone and desktop, light and dark. They come from the demo build. On the real site, the Afiyeat Picks section shows real approved collections, and it is hidden until some are approved.
2. **Merge the release branch into `main`:** PR #40, then its base PR #38. This is the same merge the 1.1 app release needs. Afterwards, re-check the 14 `sandbox_exec` restrictions.
3. **Lovable:** resolve the preview build failure (above). Then confirm the preview shows the new homepage at phone and desktop widths.
4. **Before Publish:**
   - In Lovable › More › Analytics/SEO, check that no project-level social image or description overrides `index.html`. The old image came from Lovable's social-image setting.
   - Guest-browsing go-live controls (blocker 6) apply, because the homepage links to Afiyeat Picks.
5. **Publish**, with separate approval.
6. **After publishing:**
   - Fetch `https://afiyeat.com/`: check the title, the description and `og:image` = `/og-image.png`.
   - Fetch `https://afiyeat.com/og-image.png` and `/llms.txt`.
   - Check that the homepage, sign-in, Terms, Privacy and Support load.
   - Check a link preview in Messages.
   - Check that no food-only copy remains.
