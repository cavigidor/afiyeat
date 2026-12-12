# CP16A design tokens (proposed)

Source of truth for the preview: `src/design/tokens.css` (scoped to `html[data-design]`, demo build only).
In CP16B these values move to `:root` / `.dark` in `src/index.css`. Values are HSL triplets because the
shadcn/Tailwind setup consumes `hsl(var(--token))`.

## 1. Palette

| Role | Light | Dark | Use |
|---|---|---|---|
| Ink (text) | `#191B18` | `#ECE7DC` | Body text, titles, selected chips |
| Forest (primary) | `#194B38` | `#8FC7A6` (sage) | One main action per screen, selected tab, active segment, completion/"done" |
| Paper (background) | `#FCFAF5` | `#121412` | App background |
| Beige (quiet surface) | `#F3EFE5` | `#262A25` | Inputs, idle chips, segment tracks, secondary buttons — not whole screens |
| Card / sheet | `#FFFFFF` | `#1A1D1A` / popover `#222622` | Sheets, menus, photo cards only |
| Secondary text | `#5C6058` | `#A6AA9F` | Metadata, captions, labels |
| Accent (highlight) | `#E3ECE6` / forest text | `#1E2F25` / sage text | Hover, highlighted row (replaces mustard yellow) |
| Hairline border | `#DDD7C8` | `#333830` | Dividers (decorative, no contrast requirement) |
| Field outline | `#8E8A7E` | `#6C7166` | Input borders (≥3:1 non-text) |

The starting values from the brief were kept unchanged; the only refinement is the dark palette,
which is designed (warm near-black, sage primary), not an inversion: forest on near-black is only
2.0:1, so dark mode uses a lighter sage with dark text on filled buttons.

## 2. Semantic colours

Never used alone: each state also has an icon or text ("Failed", "Saved", "To try").

| Token | Light (fg / surface) | Dark (fg / surface) |
|---|---|---|
| `--destructive` / `--danger-surface` | `#B42318` / `#FBE9E7` | `#F59A90` / `#321D1B` |
| `--warning` / `--warning-surface` | `#8A5300` / `#FBF0D9` | `#E9BA5D` / `#2E2719` |
| `--success` / `--success-surface` | `#1F6E43` / `#E5F1E8` | `#85C79E` / `#1E2F25` |
| `--star` (ratings) | `#9A6A12` | `#E0B45C` |
| `--disabled` | `#918F88` | `#6C7166` (plus 50% opacity on controls) |

Status colours for list items ("To try", "Done", custom statuses) stay neutral text + icon; only
"Done" uses success/forest.

## 3. Contrast (WCAG 2.x, computed; also asserted in `tests/designPreview.test.tsx`)

| Pair | Ratio | Needs |
|---|---|---|
| Ink on paper | 16.62 | 4.5 ✔ |
| Secondary text on paper / beige / white | 6.16 / 5.59 / 6.42 | 4.5 ✔ |
| Paper on forest (filled button) | 9.56 | 4.5 ✔ |
| Forest on beige / on accent | 8.69 / 8.27 | 4.5 ✔ |
| Error on paper / on danger surface | 6.30 / 5.61 | 4.5 ✔ |
| Warning on its surface | 5.60 | 4.5 ✔ |
| Success on its surface | 5.37 | 4.5 ✔ |
| Star on paper | 4.53 | 3.0 (icon) ✔, 4.5 (number) ✔ |
| Field outline on paper | 3.31 | 3.0 ✔ |
| Disabled text on paper | 3.10 | exempt (disabled), never sole carrier |
| Dark: text on background / on card | 15.01 / 13.63 | 4.5 ✔ |
| Dark: secondary on background / card / beige | 7.82 / 7.25 / 6.32 | 4.5 ✔ |
| Dark: button text on sage | 8.87 | 4.5 ✔ |
| Dark: sage on background | 9.60 | 4.5 ✔ |
| Dark: error / warning / success on their surfaces | 7.41 / 8.20 / 7.16 | 4.5 ✔ |
| Dark: star | 9.65 | ✔ |
| Dark: field outline | 3.69 | 3.0 ✔ |
| (Current design, for reference) white on chili primary | 4.78 | 4.5 ✔ (barely) |

## 4. Shape and elevation

| Token | Current | Proposed | Use |
|---|---|---|---|
| `--radius` (lg) | 16 px | 10 px (md 8, sm 6) | Buttons, inputs, list glyphs |
| `--radius-xl` | 12 px | 12 px | Photo cards |
| `--radius-2xl` | 16 px | 14 px | Sheets' top corners |
| `--radius-3xl` | 24 px | 16 px | Rare |
| `rounded-full` | everywhere | chips, avatars, icon buttons only | |
| `--elev-sm`, `--elev` | Tailwind default shadows | **none** | Cards sit flat; separation by spacing/hairlines |
| `--elev-md` | default | 1 px hint | Active segment |
| `--elev-lg/xl` | default | soft, large | Sheets, menus, popovers only |
| Blur | 8 files | none | Solid bars |

## 5. Type scale (rem → pt at 100% text size; scales with Dynamic Type/text setting)

| Class | Size / line | Weight | Use |
|---|---|---|---|
| `.type-page-title` | 26 / 32, −1.5% | 600 | Tab page titles (Lists, Activity, Profile) |
| `.type-title` | 22 / 28 | 600 | Detail titles (list name, collection) |
| `.type-section` | 17 / 24 | 600 | Section headings |
| `.type-item-name` | 16 / 22 | 500 | List and item names |
| `.type-body` | 15 / 22 | 400 | Body, descriptions |
| `.type-meta` | 13 / 18 | 400, secondary | Counts, place, date |
| `.type-label` | 13 / 18 | 500, secondary | Field labels (sentence case, no tracking) |
| `.type-caption` | 12 / 16 | 400, secondary | Footnotes, legal-ish hints |
| `.type-number` | 28 / 32 | 600, tabular | Passport/achievement numbers |
| Buttons | 15 / 20 | 500 | All buttons |
| Tab bar labels | 11 / 13 | 500 | Bottom navigation only — the single place 11 pt is allowed |
| `.type-editorial` | inherits | 500 | Optional EB Garamond for Afiyeat Picks titles only |

Rules: weights 400/500/600 only (no 700); no uppercase labels; no letter-spacing except the
−1.5% on page titles; no italic display words; no arbitrary `text-[Npx]`.

## 6. Spacing

4 pt base, 8 pt rhythm: 4, 8, 12, 16, 24, 32, 48. Screen side padding 16 (20 on ≥430 pt).
Row heights: list rows ≥ 60–64, settings rows ≥ 48, all touch targets ≥ 44×44 (chips can be
40 visible with a 44 touch area via `::after`).

## 7. Buttons

| Kind | Look | Rule |
|---|---|---|
| Primary | Forest fill, paper text, h-11, radius 10 | One per screen/sheet (Save, Create, Find people) |
| Secondary | Beige fill, ink text | Alternative actions (Save on a Picks row, Cancel in forms) |
| Text / ghost | No fill, forest or ink text, h-11 | Header actions ("New list", "Find people") |
| Destructive | Error text (ghost) in menus; error fill only in the final confirmation dialog | Always confirmed |
| Icon | 44×44, no fill, ink icon, aria-label required | Back, search, options |

The FAB stays as the single global "add" action (CP4 universal quick save) — the header "+" on
Lists is replaced by a text button for creating a *list*, which is a different action.
