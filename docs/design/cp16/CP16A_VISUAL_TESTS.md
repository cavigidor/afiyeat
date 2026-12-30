# CP16A visual test results (historical - the preview comparison)

> Screenshots, sheets and raw editor-fit output referenced here live on the `cp16/visual-identity-preview` branch (commit c7a531c). CP16B results: `VISUAL_TESTS.md`.

Tools (all local, demo build, headless Chromium):
- `scripts/preview/design-compare.mjs`: same scene, same demo data, every design.
- `scripts/preview/design-sheets.py`: side-by-side sheets in `screens/`.
- `scripts/preview/editor-fit.mjs`: the CP15.1 compact-editor measurements.

Satoshi was **not** measured: the font isn't in the repository and couldn't be downloaded here (see
TYPOGRAPHY_COMPARISON.md). Once you add it with the launcher, `npm run design:compare` includes it
automatically.

## Coverage

There are 300 screenshots in total: 22 scenes × current/Host Grotesk.

**Viewports**
- 390×844 (iPhone 15/16)
- 320×568 (iPhone SE 1st gen; smallest supported)
- 430×932 (Pro Max)
- 1280×800 (desktop)
- 390×508 (keyboard open)

**Conditions:** light and dark; text at 100% and 130%.

**Scenes**
- Main screens: Explore, Explore with a place preview, Lists hub, My Restaurants, a preset list (Wines), a shared list, item detail, editor, editor with keyboard, Profile, My Passport, Achievements, Afiyeat Picks, a Picks collection, Activity, New list.
- Stress scenes:
  - long list and place names (Turkish and Spanish characters)
  - 6 statuses and 8 categories
  - an empty list
  - simulated server errors on My Passport and Achievements

**What the sheets show.** Each sheet in `screens/` is current | Host Grotesk for one scene,
viewport, theme and text size. The dark "current" column is the dark palette already in
`index.css`, which the app never turns on today.

## Results

| Measure | Current | Host Grotesk |
|---|---|---|
| Horizontal overflow (page wider than screen) | 0 / 150 | **0 / 150** |
| Clipped single-line text, not counting screen-reader-only text | 0 | **0** |
| Touch targets under 44 pt (sum over all shots) | 1,250 | **108** |
| Shots with no target under 44 pt | 18 / 150 | **126 / 150** |
| Font actually rendered | Poppins (150/150) | Host Grotesk Variable (150/150) |
| Layout shift at load (max CLS) | 0.016 | **0.001** |
| Requests leaving the machine (fonts, CDNs) | none | **none** |
| Page title | 24–30 px / 700 | 26 px / 600 (22 px detail titles) |
| Sign-in / sign-up font | Poppins | **Poppins (locked; tested)** |

**Where the remaining sub-44 pt targets are** (Host Grotesk). These are all screens planned for CP16B:
- My Restaurants: legacy toolbar icons are 38×44, and the price and search fields are 40 pt.
- Profile: the avatar button is 32 pt, the form fields are 40 pt, and a toggle is 24 pt tall.
- The "Discover" rail on Afiyeat Picks: the author chips are 28 pt, the search field is 40 pt, and the "See all" link is 20 pt tall.
- Desktop navigation links are 24 pt tall. This is fine for a mouse, but they'll be made taller anyway.

**Error states.** "Couldn't load your Passport / Achievements" shows a working Try again button
(44 pt) in both designs.

## Compact editors (CP15.1 requirements)

"Overflow" is how far the editor body scrolls inside its fixed frame. At 390×844 it must be 0 (no
vertical scrolling). On smaller screens it is bounded scrolling, and Save must stay visible.

| Editor | 390×844, current | 390×844, Host | 320×568, current | 320×568, Host | Keyboard open (390×508), Host |
|---|---|---|---|---|---|
| Quick add → restaurant | 0 | **0** | 147 | **147** | 207 |
| Quick add → custom list | 0 | **0** | 151 | **151** | 131 |
| Quick add → shared list | 0 | **0** | 233 | **233** | 213 |
| Restaurant add | 0 | **0** | 19 | **19** | 79 |
| Restaurant edit | 0 | **0** | 149 | **149** | 129 |
| Custom item edit | 0 | **0** | 19 | **19** | 0 |
| Custom item edit (Books) | 0 | **0** | 0 | **0** | 0 |
| Shared item edit | 0 | **0** | 101 | **101** | 81 |
| Save/Add visible | always | **always** | always | **always** | **always** |
| Targets under 44 pt | 0 | **0** | 0 | **0** | 0 |

Shared add and Quick add place save from their own rows, so they have no Save by design.

**At 130% text**, both designs run past the 390×844 frame in the Quick Add shared editor:
- current: 0 / 6 / 108 px
- Host Grotesk: 6 / 12 / 115 px

In both designs Save stays visible and scrolling is bounded. Host Grotesk is within 7 px of the
current design everywhere. Raw output is in `editor-fit/`.

## Unit tests added

`tests/designPreview.test.tsx` (21 tests) checks:
- The design is "current" unless the preview sets it.
- Only `main.tsx` imports the preview, behind the demo-build check.
- Nothing else sets the design attribute.
- Satoshi is never placed where a production build would pick it up.
- Production keeps today's radii, shadows and font.
- Sign-in and sign-up keep Poppins.
- The 14 palette pairs meet WCAG AA.
- Host Grotesk and EB Garamond are OFL with Turkish (latin-ext) coverage.
