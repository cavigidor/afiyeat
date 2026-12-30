# CP16 — Visual identity

CP16A proposed a new visual identity, and the owner approved it. CP16B (branch `cp16/visual-identity`)
makes it the production design:
- **Host Grotesk** as the app typeface
- **forest green, ink, beige and paper** as the palette
- **green** for every primary action and selection
- **flat surfaces**
- **system dark mode**

The CP16A comparison is preserved on the `cp16/visual-identity-preview` branch.

## See it on your Mac

This uses a separate folder, so your release checkout is not touched. Paste this into Terminal:

```bash
git clone --branch cp16/visual-identity https://github.com/cavigidor/afiyeat.git ~/afiyeat-cp16-preview && cd ~/afiyeat-cp16-preview && npm run design:preview
```

- It installs packages, builds the demo app, and opens `http://127.0.0.1:4320/?reset#/explore`.
  Stop it with Ctrl+C.
- Next time, run `cd ~/afiyeat-cp16-preview && git pull && npm run design:preview`.
- **Demo data only.** An in-browser fake backend stands in for the server: nothing reaches Afiyeat's
  servers, and nothing is deployed.
- **Dark mode** follows your Mac (System Settings → Appearance), and you can switch it while the page
  is open. For phone sizes, open Chrome or Safari's responsive design mode at 390×844.
- On the Lists tab, the icon left of "New list" switches between the grid and rows.

## Documents

| File | What |
|---|---|
| `CP16B_REPORT.md` | What changed, screen by screen, with test results and limitations |
| `DESIGN_SYSTEM.md` | **How to design CP17–CP23**: rules for typography, colour, surfaces, components and touch |
| `DESIGN_TOKENS.md` | Final palette, light and dark, contrast, radii, elevation, type scale |
| `FONT_LICENSES.md` + `licenses/` | Host Grotesk (OFL) and Poppins (OFL); what was not shipped |
| `VISUAL_TESTS.md` | Before and after measurements: overflow, clipping, touch targets, fonts, layout shift, colours, editors |
| `ACCESSIBILITY.md` | Contrast, targets, text size, focus, screen-reader labels |
| `NATIVE_VERIFICATION.md` | What still needs a real iPhone |
| `screens/` | Side-by-side sheets: CP15.1 release candidate · CP16A preview · CP16B final |
| `DESIGN_AUDIT.md`, `TYPOGRAPHY_COMPARISON.md`, `CP16A_*` | CP16A audit and comparison (history) |

## Regenerating the evidence

```bash
npm run build:demo
node scripts/preview/design-compare.mjs --out /tmp/shots --label final --viewports phone,small,keyboard --themes light,dark
node scripts/preview/editor-fit.mjs --out /tmp/fit
python3 scripts/preview/design-sheets.py /tmp/shots /tmp/sheets
```
