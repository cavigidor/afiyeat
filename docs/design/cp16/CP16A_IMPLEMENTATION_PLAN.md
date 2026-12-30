# CP16B implementation plan (written in CP16A; superseded by CP16B_REPORT.md)

## How the preview is built (so CP16B is mostly deletion)

- `src/design/tokens.css` holds the proposed tokens under `html[data-design='host'|'satoshi']`.
- Components read `useNewDesign()` and branch; the "current" branch is byte-for-byte what ships today.
- Tailwind now reads radius, shadow and font from CSS variables whose `:root` values equal today's,
  so the production build is unchanged (verified: no preview code or Host Grotesk in `dist/`).
- The preview module is imported only when `VITE_DEMO === "1"`.

## CP16B steps

1. **Tokens to production.** Move the light tokens into `:root` and the dark tokens into `.dark` in
   `src/index.css`; import Host Grotesk from `index.css` (latin + latin-ext only); keep `--font-auth`
   Poppins and the `auth-typography` lock; add `<link rel=preload>` for the two latin woff2 files and
   keep the "wait for font before first render" step from the preview.
2. **Remove the branches.** Delete every `newDesign ? … : …` current branch (≈20 components, listed in
   `git diff efbe7ea -- src`), then delete `useDesign`, the switcher, `tokens.css` and the demo hook.
   Tests that assert old classes (pills, aria texts) are updated in the same commit; the aria-label
   "Only the two of you can see this list" is preserved.
3. **System dark mode.** Toggle `.dark` from `prefers-color-scheme` (and Capacitor's status-bar style);
   check MapKit's colour scheme follows; screenshots of every screen in dark.
4. **Dynamic Type.** Map iOS text size to the root font size (Capacitor TextZoom or a native bridge);
   verify at 130% and 160%.
5. **Screens not yet converted in the preview** (audit P1/P2 first):
   - My Restaurants onto the Lists V2 template (largest item; may deserve its own checkpoint).
   - Profile: grouped settings rows; one name "My Passport"; "Places" stat label; drop the header avatar
     where the Profile tab exists.
   - Explore: shorter search placeholder; solid search field; Search page 44 pt buttons.
   - Remaining gradients (recipe cards, item photo overlays, public pages), pills ("To Go"),
     `font-bold`, `uppercase`/`tracking`, `text-[Npx]` sweep.
   - Customize, New list, Import from Apple Notes (shorter steps), notifications/activity rows,
     loading skeletons matching rows, public profile/list pages.
6. **Acknowledgements.** Add Host Grotesk (and EB Garamond if adopted) OFL notices to the in-app
   licences/Acknowledgements screen.
7. **Out of scope for CP16B** (unchanged from the brief): guest browsing (CP17), curated collections
   (CP18), homepage (CP19), loading/transitions (CP20), logo animation (CP21), globe/maps (CP22);
   auth behaviour, privacy, schemas, business logic, landing route (Explore).

## CP16B test plan

- Full suite + typecheck + lint + production and demo builds.
- `design-compare` (renamed to a before/after against efbe7ea) at 390×844, 320×568, 430×932,
  1280×800 and keyboard-open, light/dark, 100%/130%: 0 horizontal overflow, 0 sub-44 pt targets on
  converted screens, CLS 0, 0 external requests.
- `editor-fit` at 390×844 (no vertical scroll in any compact editor) and 320×568 (bounded, Save always
  visible) — numbers must match CP15.1.
- Contrast assertions (already in `tests/designPreview.test.tsx`) move to the production tokens.
- Native build + TestFlight only when separately authorised.
