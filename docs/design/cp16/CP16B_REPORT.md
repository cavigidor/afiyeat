# CP16B implementation report

Branch: `cp16/visual-identity`. It is based on the approved CP16A commit `c7a531c`, which in turn is
based on the CP15.1 release candidate `efbe7ea`.
- No merge, deployment, SQL, native build or TestFlight upload.
- No changes to database schemas, auth behaviour, privacy, permissions, list semantics, visit dates,
  notification schedules, Apple Maps data handling or navigation destinations. The landing route is
  still Explore.

## 1. Palette and typeface (production)

**Palette**
- **Light:** forest `#194B38`, ink `#191B18`, beige `#F3EFE5`, paper `#FCFAF5`.
- **Dark:** a designed palette: near-black `#121412`, warm off-white text, and sage `#8FC7A6` as the
  accessible green.
- **Semantic colours** for error, warning, success, ratings and disabled.
- **Where:** all in `src/index.css`. HSL values are exact; the tests convert them back and check
  contrast.

**Removed**
- The chili-red, burnt-orange and mustard tokens.
- The old navy dark palette.

**Host Grotesk**
- Used for the whole signed-in app, the public product pages, dialogs and sheets.
- Bundled locally in latin and latin-ext (Turkish and Spanish included), with system fallbacks and the
  OFL licence kept.
- The latin file is preloaded from `index.html`. Nothing waits for it, and nothing is fetched from the
  network.

**Poppins** is kept for:
- sign-in, sign-up and account setup
- the public homepage (until CP19)
- the "Afiyeat" wordmark

**Unchanged**
- The logo: its size and the header height are back to their pre-CP16A values.
- The Apple and Google buttons: corner radius pinned and tested.

**Removed from the product:** the CP16A switcher, the scoped preview tokens, Satoshi and EB Garamond.

## 2. Green interaction highlights

Green is used for:
- filled buttons (Save, Add, Create list, the floating Add button)
- selected Explore filters, category chips and Picks preset chips (filled green)
- selected status segments, tabs, editor status, Customize options and view toggles (green text,
  semibold, a thin green outline on white)
- the selected tab-bar item and the desktop nav
- switches and checkboxes
- focus rings
- the Modify toggle on My Restaurants

The rendered colours were measured on every selected control in 276 shots: forest or sage only, never
black or red (`VISUAL_TESTS.md`).

Black is now for text and neutral icons only. Meaningful colours are kept:
- preset glyph colours, with dark versions
- list and type colours
- badge art
- three pin types (green saved, gold community, slate-blue Apple Maps)

## 3. Screen by screen

| Screen | Changes |
|---|---|
| **Explore** | Shorter placeholder ("Search places or areas"); green selected filters; solid list header; 44 pt map buttons; three distinct pin colours and glyphs; the map follows dark mode (MapKit `colorScheme`). Map-first layout, Picks access, filtering and search are unchanged. |
| **Lists hub** | **Grid** (default, refined: beige tiles, no borders or shadows) **or rows**, switched from the header and remembered on the device (`afiyeat-lists-hub-view-v1`; no migration). Both show My Restaurants, Recipes, every list and Surprise Me. Shared, Discover, New list and Add item are unchanged. |
| **Personal and shared lists** | One-line status segments with inline counts (green when selected), green chips, a beige sort chip, flat rows, solid sticky headings, a solid Quick Add bar, and item-sheet statuses in green. Audience and "Only you two" are on the meta line (labels kept). Shared-list behaviour is untouched. |
| **My Restaurants** | Lists V2 header: back to Lists, glyph, title and "N to go · M been there", with 44 pt icon actions (Surprise me, Modify/Done, Export PDF). It is no longer wrapped in a card. Search, price, type and sort controls are restyled as beige chips. To Go / Been There tabs are full width with inline counts. Rows are divided, and cards have a 2:1 image or a quiet placeholder with no gradient. Status and price are words; ratings use the star colour. The detail dialog has status as text and no gradient. All features, filters and data are unchanged; this is presentation only. |
| **Add/Edit editors** | CP15.1 layout kept. Green Save and selection, sentence-case labels, beige idle chips, card inputs. Fit is identical (below). |
| **Profile** | Avatar and counts on the page (44 pt edit and count buttons). "Profile details" form in one card with Save as the primary action. **You** group: My Passport, Achievements, Invite friends (now with a chevron). Then Notifications, Sign-in methods and Blocked accounts. **Afiyeat** group: Shape Afiyeat, Help & Support. **Account** group: Log Out. Then the Danger Zone (outlined Delete Account). Both Passports stay separate, and every control is still there. |
| **My Passport / Achievements** | CP16A layouts kept. Error states are open (no card). The Achievements count keeps its screen-reader sentence. Badge art and calculations are untouched. |
| **Afiyeat Picks** | Flat cover tones (the gradients are gone from the shared `COVERS`). Sentence-case "Official Afiyeat"; source line "Afiyeat Picks · ☕ Coffee Shops · Chicago". Rows with green-outlined Save. The Discover section is no longer a tinted box; chips are green. Host Grotesk headings (no serif). |
| **Everything else** | Activity, Search (44 pt back and clear), Recipes (back, beige sort chips, no gradient), Apple Notes import (44 pt controls, warning tokens), New list, Customize, Surprise Me (beige and green chips), Shape Afiyeat, Notifications, public profile and list, error, empty and offline states: tokens, type scale, flat surfaces, 44 pt targets. No obvious leftovers of the red theme or of Poppins (0 of 276 shots). |
| **App-wide components** | Buttons at least 44 pt (15 pt text); inputs and selects 44 pt on card. Sheet and dialog close buttons are 44 pt. Card: hairline, no shadow, 17 pt title. Switch: 44 pt hit area. `SettingsGroup` / `SettingsRow` added. `tailwind-merge` knows the `type-*` sizes. |

## 4. Before and after screenshots

`screens/` holds 149 sheets. Each shows **CP15.1 RC | CP16A preview | CP16B** with the same demo data.
- The dark sheets show preview | final, because the RC had no dark mode.
- `profile-full-page__…` shows the whole Profile in light and dark.

## 5. System dark mode and text size

**Dark mode**
- `src/lib/appearance.ts` follows `prefers-color-scheme`: at start, on live changes, on
  `visibilitychange` and on Capacitor `appStateChange`.
- It sets the `.dark` class, `theme-color` and the status-bar style.
- `index.html` paints the dark background before any script runs.
- Maps switch their colour scheme.
- Tested with unit tests and emulated system appearance in Chromium.

**Text size**
- iOS Dynamic Type is read through `font: -apple-system-body` and scales the rem type, capped at 130%.
- Browsers without it stay at 100%.
- Investigated first: Capacitor has no text-zoom plugin installed, and the native config sets no font
  scaling, so this web-only route avoids new native code.
- **Not verified on an iPhone.** See `NATIVE_VERIFICATION.md`, which also lists the native follow-ups:
  the static native and splash background in dark mode, and a fallback bridge if WebKit doesn't report
  the text size.

## 6. Accessibility and editor fit

- **Contrast:** every pair ≥ AA in both themes.
- **Touch targets:** 665 → 40 small targets, and the remaining 40 are on the desktop-only sidebar.
  274 of 276 shots are clean.
- **Larger text:** 130% is clean.
- **Editors:** 0 px scroll at 390×844 in every editor; the 320×568 and keyboard numbers are identical to
  CP15.1; Save is always visible.
- Details: `ACCESSIBILITY.md`, `VISUAL_TESTS.md`.

## 7. Automated tests

| Check | Result |
|---|---|
| Full suite | **1,323 passed** (82 files) |
| `npm run typecheck` | clean |
| `npm run lint` | 0 errors (18 warnings, all `react-refresh/only-export-components`, as before) |
| Production build | passes. The preload link is present. No preview switcher, Satoshi, EB Garamond or `data-design` code or files in `dist/`. |
| Demo build | passes |
| Visual runs | `design-compare` (RC, preview and final; 458 shots) and `editor-fit` (100%, 130%, keyboard) |

**How 1,292 became 1,323**
- 21 CP16A preview-only tests were removed with the preview.
- 52 CP16B tests were added in `tests/designSystem.test.tsx`. They cover:
  - tokens and contrast
  - Host Grotesk and the preserved Poppins screens
  - the official sign-in buttons
  - green interaction states
  - dark mode
  - text scale
  - the grid/list preference
  - the absence of preview assets

**Existing tests that changed**
- *Achievements:* the "N of 12 badges unlocked" sentence is now screen-reader text beside the visual
  "9 / 12". The test is unchanged and passes.
- *Shared list:* the privacy label is kept on a `role="note"`. The test is unchanged.
- *Picks:* "Afiyeat Picks" restored to the source line. The test is unchanged.
- *My Passport:* one assertion now checks the page heading instead of the tagline CP16A removed. This
  checks the same navigation.

No functional assertion was weakened.

## 8. Remaining inconsistencies and limitations

- **Not tested on a real iPhone:**
  - dark mode switching
  - status bar
  - safe areas
  - MapKit dark tiles
  - Dynamic Type
  - font rendering
  - the light native background on a dark cold launch (needs native work)
- **My Restaurants desktop sidebar:** the type list has small icon buttons, used with a mouse only.
- **Homepage:** keeps its CP19-era layout and Poppins. Shared tokens make its accents green.
- **Profile stat "Restaurants"** is kept, because it counts My Restaurants only.
- **Auth screens:** typography unchanged. They inherit the new colours, 44 pt inputs and flat card;
  the official buttons are pinned unchanged.
- **No in-app acknowledgements screen** for the font licences (recommended).
- **Visual regression** is by measurement and side-by-side review. The CP16B sheets can become the
  pixel baseline.
