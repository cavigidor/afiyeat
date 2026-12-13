# CP16B visual test results

Three builds were run through the same scenes with the same demo data:

| Label | Build | Notes |
|---|---|---|
| **RC** | CP15.1 release candidate `efbe7ea` (demo) | Light only, because it has no dark mode |
| **Preview** | CP16A approved preview `c7a531c` (demo, Host Grotesk option) | |
| **Final** | CP16B `cp16/visual-identity` (demo) | |

Tool: `scripts/preview/design-compare.mjs` (headless Chromium, device scale 2). Raw numbers are in
`metrics/`, and side-by-side sheets in `screens/` (`<scene>__<viewport>__<theme>[__text1.3].jpg`).

## What was covered

**Viewports**
- 390×844 (iPhone 15/16)
- 320×568 (iPhone SE 1st gen)
- 430×932 (Pro Max)
- 1280×800 (desktop)
- 390×508 (keyboard open)

**Conditions**
- Light and dark, set through the system `prefers-color-scheme` exactly as the app reads it.
- Text at 100% and 130%. 130% scales the root font size, which is what the app does with iOS
  Dynamic Type.

**Scenes**
- Explore (map, and with a place preview)
- Lists hub: grid, rows, and long names
- My Restaurants
- A preset list
- A shared list
- Item detail
- Compact editor, also with the keyboard open
- Quick Add, New list, Customize
- Profile (also full page, `profile-full-page__…`)
- My Passport, Achievements
- Picks (Discover) and a Picks collection
- Activity, Search, Recipes, Import, Surprise Me, Shape Afiyeat
- Public profile, public list
- **Stress cases:** a long list and a long place name with Turkish and Spanish characters, six statuses
  and eight categories, an empty list
- **States:** offline, error (My Passport and Achievements with simulated server failures)
- **Sign-in and sign-up**
- **The homepage**

The final build has 276 measured shots. The RC and the preview each have about 90 shots of the shared
scenes.

## Results

| Measure | RC | Preview | **Final** |
|---|---|---|---|
| Shots | 94 | 88 | **276** |
| Horizontal overflow (page wider than the screen) | 0 | 0 | **0** |
| Clipped single-line text (no ellipsis) | 0 | 0 | **0** |
| Touch targets under 44 pt (sum over all shots) | 665 | 147 | **40**, all on desktop (see below) |
| Shots with no target under 44 pt | 11 / 94 | 55 / 88 | **274 / 276** |
| Retired chili-red / orange / mustard visible on screen | 86 / 94 shots | 0 | **0** |
| Font rendered (app screens) | Poppins | Host Grotesk | **Host Grotesk Variable (262/262)** |
| Font rendered (sign-in / sign-up) | Poppins | Poppins | **Poppins (14/14)** |
| Layout shift at load (max CLS) | 0.016 | 0.118 | **0.021** |
| Requests leaving the machine (fonts, CDNs) | none | none | **none** |

Notes on these results:
- **The 2 shots with small targets** are My Restaurants at 1280×800 only. The type sidebar on desktop
  has 32×28 and 16×16 icon buttons and 20 pt type links, and it is shown only on large screens and used
  with a mouse. On phones every shot is 0.
- **Layout shift** stays below 0.1 ("good") without delaying the app for the font. The browser starts
  reading the preloaded Host Grotesk file alongside the stylesheet.

### Touch targets under 44 pt, per screen (light)

| Screen | RC 390 | Preview 390 | Final 390 | Final 320 | Final dark 390 |
|---|---|---|---|---|---|
| Explore | 19 | 0 | 0 | 0 | 0 |
| Lists hub (grid) | 12 | 0 | 0 | 0 | 0 |
| Lists hub (rows) | – | – | 0 | 0 | 0 |
| My Restaurants | 15 | 10 | **0** | 0 | 0 |
| Preset list (Wines) | 12 | 0 | 0 | 0 | 0 |
| Shared list | 6 | 0 | 0 | 0 | 0 |
| 6 statuses, 8 categories | 22 | 0 | 0 | 0 | 0 |
| Long names | 12 | 0 | 0 | 0 | 0 |
| Empty list | 11 | 0 | 0 | 0 | 0 |
| Item detail | 2 | 0 | 0 | 0 | 0 |
| Editor / with keyboard | 0 / 0 | 0 / 0 | 0 / 0 | 0 | 0 |
| Profile | 9 | 4 | **0** | 0 | 0 |
| My Passport / error | 3 / 3 | 0 / 0 | 0 / 0 | 0 | 0 |
| Achievements | 3 | 0 | 0 | 0 | 0 |
| Picks (Discover) | 16 | 3 | **0** | 0 | 0 |
| Picks collection | 6 | 0 | 0 | 0 | 0 |
| Activity | 5 | 0 | 0 | 0 | 0 |
| Search | 6 | 1 | **0** | 0 | 0 |
| Recipes | 11 | 5 | **0** | 0 | 0 |
| Import (Apple Notes) | 13 | 13 | **0** | 0 | 0 |
| Surprise Me | 10 | 10 | **0** | 0 | 0 |
| Customize | 1 | 1 | **0** | 0 | 0 |
| Public profile / public list | 7 / 12 | 2 / 7 | **0 / 0** | 0 | 0 |
| Offline | 12 | 0 | 0 | 0 | 0 |
| Sign-in / sign-up | 7 / 7 | 2 / 4 | 0 / 0 | 0 | 0 |

How targets are measured:
- **Counted:** buttons, links, tabs, radios, switches and inputs in the topmost layer only. With a sheet
  open, what is behind it isn't counted.
- **Hit area:** chips and segments count their `::after` touch extension. Checkboxes count their label.
- **Not counted:** Radix's hidden form inputs, which aren't touchable.

## Green is the interaction colour (rendered values)

The script records the computed colour of every selected control: `aria-selected`, `aria-pressed`,
`aria-checked`, the active tab and the current page.

| Theme | Selected text | Selected background | Shots |
|---|---|---|---|
| Light | forest `rgb(25,75,56)` | white (segments, tabs, toggles) or transparent (tab bar) | 176 |
| Light | paper `rgb(252,250,245)` | forest `rgb(25,75,56)` (chips, filled selections) | 50 |
| Dark | sage `rgb(143,199,166)` | card `rgb(26,29,26)` or transparent | 176 |
| Dark | `rgb(15,31,22)` | sage `rgb(143,199,166)` | 50 |
| Light / dark | ink / light text | 5% green tint with a green border (Shape Afiyeat option cards) | 3 / 3 |

No selected control rendered black or chili red. `tests/designSystem.test.tsx` also fails if
`bg-foreground` is used to mark a selection anywhere in `src/`.

## Compact editors (CP15.1 fit, final design)

"Overflow" means scrolling inside the editor's fixed frame: it must be 0 at 390×844, and bounded
elsewhere, with Save always visible. Raw output is in `editor-fit/`.

| Editor | 390×844 | 320×568 | Keyboard open 390×508 | 130% text 390×844 |
|---|---|---|---|---|
| Quick Add → restaurant | **0** | 147 | 207 | 6 |
| Quick Add → custom list | **0** | 151 | 131 | 12 |
| Quick Add → shared list | **0** | 233 | 213 | 115 |
| Restaurant add | **0** | 19 | 79 | 0 |
| Restaurant edit | **0** | 149 | 129 | 0 |
| Custom item edit | **0** | 19 | 0 | 0 |
| Custom item edit (Books) | **0** | 0 | 0 | 0 |
| Shared item edit | **0** | 101 | 81 | 0 |
| Save / Add visible | always | always | always | always |
| Targets under 44 pt | 0 | 0 | 0 | 0 |

Every number at 390×844 and at 320×568 is identical to CP15.1 and to the CP16A preview. Shared add and
Quick Add place save from their own rows, so they have no Save by design.

## Enlarged text (130%)

- **Final, 12 scenes × light and dark:**
  - Lists (grid and rows), My Restaurants, the preset list, the shared list, the editor, Profile,
    My Passport, Achievements, long names, many statuses, sign-in
  - 0 overflow, 0 clipped text, 0 targets under 44 pt
- **RC at 130%:** 0 overflow (6 scenes).

## Not covered by these runs

- Real iOS rendering: WebKit on a device, the native status bar, safe areas and real MapKit tiles. See
  `NATIVE_VERIFICATION.md`.
- **Pixel-diff regression.** The comparison is by measurement and by side-by-side review. There is no
  approved image baseline yet; the CP16B sheets in `screens/` can serve as one from now on.
