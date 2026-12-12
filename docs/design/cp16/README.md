# CP16A — Visual identity preview

## Open the preview on your Mac

```bash
cd ~/path/to/afiyeat          # your clone
git fetch origin && git checkout cp16/visual-identity-preview
npm run design:preview
```

It installs packages if needed, builds the demo app, starts a local server and opens
`http://127.0.0.1:4320/?reset#/explore?design=host&switcher=1`. Stop it with Ctrl+C.
Add `-- --no-build` to reopen faster after the first run.

- **Demo data only.** The demo runs an in-browser fake backend: it never contacts Afiyeat's servers
  and writes nothing anywhere except your browser's local storage. Nothing is deployed.
- Tap **Aa** (top right) to switch **Current / Host Grotesk / Satoshi**, **Light / Dark**, text size
  **100 / 115 / 130%**, and the optional **serif titles on Afiyeat Picks**. Every option shows the
  same demo data. Best viewed with the browser's device toolbar set to an iPhone (390×844).
- **Satoshi** isn't in the repository (licence). The launcher offers to download it from Fontshare
  (this download link couldn't be tested from my workspace; if it fails, download the zip from
  fontshare.com/fonts/satoshi yourself), or use your own copy: `npm run design:preview -- --satoshi ~/Downloads/Satoshi_Complete.zip`.
  It stays in the git-ignored `.design-preview-fonts/` folder.
- Screens worth comparing: Explore, Lists, a list (My Restaurants, Wines, Books), the shared list,
  an item and its editor, Profile, My Passport, Achievements, Afiyeat Picks and a collection, Activity.
- Sign-in/sign-up keep Poppins in every option (by design).

## Files

| File | What |
|---|---|
| `DESIGN_AUDIT.md` | Findings, reference review, priorities |
| `DESIGN_TOKENS.md` | Palette, semantic and dark colours, contrast, radius, elevation, type scale, spacing, buttons |
| `TYPOGRAPHY_COMPARISON.md` | Host Grotesk vs Satoshi (+ serif option), licences, recommendation |
| `IMPLEMENTATION_PLAN.md` | Proposed CP16B rollout and test plan |
| `VISUAL_TESTS.md` | Measurements: overflow, targets, clipping, fonts, CLS, editors |
| `editor-fit/` | Raw compact-editor measurements |
| `licenses/` | OFL texts for the bundled fonts |
| `screens/` | Side-by-side sheets (current · Host Grotesk) |

Regenerate the screenshots: `npm run build:demo && npm run design:compare -- --out /tmp/shots`.
