# Afiyeat design tokens (CP16B, production)

Source of truth: `src/index.css` (`:root` for light, `.dark` for dark). Tailwind reads them through
`tailwind.config.ts` (`hsl(var(--token))`, `var(--radius-*)`, `var(--elev-*)`, `var(--font-sans)`).
The HSL values are exact: each one renders the hex shown. `tests/designSystem.test.tsx` converts every
HSL value back to RGB and checks it, along with all the contrast pairs below.

## 1. Brand palette

| Token | Hex | Role |
|---|---|---|
| `--forest` | `#194B38` | Brand green. Used for primary actions, selection and focus. |
| `--ink` | `#191B18` | Text, headings and neutral icons. |
| `--paper` | `#FCFAF5` | App background. |
| `--beige` | `#F3EFE5` | Quiet surfaces: inputs, chips, tiles and secondary buttons. |

## 2. Semantic tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | paper `#FCFAF5` | `#121412` | Page |
| `--foreground` | ink `#191B18` | `#ECE7DC` | Text |
| `--card` / `--popover` | `#FFFFFF` | `#1A1D1A` / `#222622` | Sheets, menus, photo cards, grouped settings |
| `--primary` | forest `#194B38` | sage `#8FC7A6` | Filled buttons, Save/Add, selected filters, tabs and statuses, switches, checkboxes, focus ring, selected tab-bar item |
| `--primary-foreground` | paper | `#0F1F16` | Text and icons on primary |
| `--secondary` / `--muted` | beige `#F3EFE5` | `#262A25` | Secondary buttons, tiles, chips, segment tracks |
| `--muted-foreground` | `#5C6058` | `#A6AA9F` | Metadata, captions, labels |
| `--accent` / `--accent-foreground` | `#E3ECE6` / forest | `#1E2F25` / sage | Green tint: hover, pressed, highlighted rows |
| `--destructive` | `#B42318` | `#F59A90` | Delete and errors |
| `--warning` / `--warning-surface` | `#8A5300` / `#FBF0D9` | `#E9BA5D` / `#2E2719` | Warnings |
| `--success` / `--success-surface` | `#1F6E43` / `#E5F1E8` | `#85C79E` / `#1E2F25` | Meaningful success (not decoration) |
| `--danger-surface` | `#FBE9E7` | `#321D1B` | Error panels |
| `--star` | `#9A6A12` | `#E0B45C` | Rating stars |
| `--border` | `#DDD7C8` | `#333830` | Hairlines (decorative) |
| `--input` | `#8E8A7E` | `#6C7166` | Field outlines (non-text 3:1) |
| `--disabled` | `#918F88` | `#6C7166` | Disabled text (never the only signal) |
| `--chart-1…5` | forest, gold, blue, red, violet | lighter versions | Charts. Not all green, so series stay distinguishable. |

Colours that are kept on purpose, outside the tokens:
- **List glyphs:** each Lists V2 preset has its own colour and a lighter dark-mode version (`ListGlyph.tsx`).
- **Custom lists:** emoji tiles tinted with the list's own colour.
- **Achievement badges:** the badge art keeps its own colours.
- **Restaurant type badges:** keep the folder colours.
- **Explore pins:**
  - saved: green, bookmark glyph
  - community: gold `--star`, star glyph
  - Apple Maps results: slate blue `#3E5C76`, pin glyph
- **Afiyeat Picks covers:** flat tones `#194B38`, `#8A5A1F`, `#2F2A3A`, `#3E6B52`, `#191B18`.

## 3. Contrast (computed from the values in index.css)

| Pair | Light | Dark | Needs |
|---|---|---|---|
| Text on background | 16.62 | 15.01 | 4.5 |
| Text on card | 17.34 | 13.79 | 4.5 |
| Secondary text on background / card / beige | 6.16 / 6.42 / 5.59 | 7.82 / 7.19 / 6.16 | 4.5 |
| Text on a filled green button | 9.56 | 8.87 | 4.5 |
| Green on card (selected tabs, segments, toggles) | 9.98 | 8.82 | 4.5 |
| Green on background / on beige | 9.56 / 8.69 | 9.60 / 7.56 | 4.5 |
| Green on the green tint | 8.27 | 7.31 | 4.5 |
| Error on background; text on a destructive button | 6.30 | 8.73 | 4.5 |
| Warning on its surface | 5.60 | 8.20 | 4.5 |
| Success on its surface | 5.37 | 7.16 | 4.5 |
| Star on card | 4.73 | 8.79 | 3 (icon) |
| Field outline on background | 3.31 | 3.69 | 3 (non-text) |

## 4. Shape, elevation, spacing

| Token | Value | Use |
|---|---|---|
| `--radius` (`rounded-lg`) | 10 px; `md` 8, `sm` 6 | Buttons, inputs, glyph tiles, segments |
| `--radius-xl` | 12 px | Cards, tiles, grouped settings |
| `--radius-2xl` / `3xl` | 14 / 16 px | Sheets, large media |
| `rounded-full` | | Chips, avatars, the floating Add button |
| `--elev-sm`, `--elev` | none | Cards and buttons are flat |
| `--elev-md` | 1 px hint | |
| `--elev-lg` / `xl` / `2xl` | soft | Sheets, menus, popovers, and floating map controls |
| Spacing | 4 pt base; 8, 12, 16, 24, 32, 48 | Page side padding 16 pt |
| Touch targets | at least 44×44 pt | Every button size; chips and segments are 40 pt visible with a 44 pt hit area |

## 5. Type scale

The type scale is set by classes in `src/index.css`. The font is Host Grotesk; sizes are in rem, so
they grow with the text-size setting.

| Class | Size / line height | Weight | Use |
|---|---|---|---|
| `type-page-title` | 26 / 30, −1.5% | 600 | Tab page titles |
| `type-title` | 22 / 26 | 600 | Detail titles: a list, a place, a collection, sheets |
| `type-section` | 17 / 22 | 600 | Section headings, card titles |
| `type-item-name` | 16 / 21 | 500 | List and item names, setting row labels |
| `type-body` | 15 / 22 | 400 | Body text and descriptions |
| `type-meta` | 13 / 18, secondary | 400 | Counts, places, dates |
| `type-label` | 13 / 17, secondary | 500 | Field labels and group headings (sentence case) |
| `type-caption` | 12 / 16, secondary | 400 | Footnotes, attribution |
| `type-number` | 28 / 31, tabular | 600 | Passport and achievement numbers |
| Buttons | 15 | 500 | |
| Tab bar labels | 11 | 500 | The only place 11 pt text is used |

The `type-*` classes are registered with `tailwind-merge` (`src/lib/utils.ts`). A component default
such as `text-lg` therefore gives way to a `type-title` passed in by the caller.
