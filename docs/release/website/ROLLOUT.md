# Public website rollout (CP16/CP19 and the 29 Dec copy pass): prepared, NOT published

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

- **Privacy Policy wording:** its first sentence reads "an app and website for saving the restaurants, recipes and places you love". It is legal text dated 8 Dec 2026. Changing it changes the policy version, and the Terms/Privacy versions are already release blocker 1. A suggested replacement, to make with the Terms reconciliation: "an app and website for discovering new favorites and keeping track of the places, books, movies, shows, travel and other things you love, and sharing them with friends."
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
