# Afiyeat design system (from CP16) — use this for CP17–CP23

Afiyeat is a lifestyle app for discovering and tracking experiences. The interface should feel calm, warm
and native to iPhone: typography and spacing do most of the work, colour is used where it means something,
and the brand green marks what you can act on or have chosen.

The values are in `DESIGN_TOKENS.md`. This page is about how to use them.

## Typography

- **Host Grotesk** is used for the whole signed-in app, the public product pages and dialogs. It is
  bundled locally, in latin and latin-ext (Turkish and Spanish included), and is never fetched from the
  network. The latin file is preloaded from `index.html`. If it isn't ready, the system font shows
  (`swap`) rather than delaying the app.
- **Poppins** is used only on sign-in, sign-up, account setup, the public homepage (until CP19) and the
  "Afiyeat" wordmark beside the logo:
  - Use `useAuthTypography()` on any new screen that must keep it.
  - Use the `font-wordmark` class for the wordmark.
- Use the `type-*` classes (see `DESIGN_TOKENS.md` §5). Don't use raw `text-[Npx]`, `font-bold`,
  `uppercase` or `tracking-*` for labels.
- **One page title per screen** (`type-page-title` on tab screens, `type-title` on detail screens). Don't
  repeat the screen name in a second heading.
- **Numbers that change** (counts, scores) use `tabular-nums` or `type-number`.
- **Never fake italics** for an "editorial" feel. The Picks serif experiment is not part of the product.

## Colour

- **Green (`primary`)** is used for:
  - one filled primary action per screen or sheet (Save, Add, Create, the floating Add button)
  - selected filters and chips (filled green)
  - selected tabs, statuses, segments and view toggles (green text and weight with a thin green
    outline on a white/card segment)
  - switches and checkboxes when on
  - focus rings
  - the selected tab-bar item
- **Ink** is used for text and neutral icons. **Never use black to mark something as selected.**
- **Beige (`muted`/`secondary`)** is used for idle chips, inputs, segment tracks, tiles and secondary
  buttons. **Paper** is the page.
- **Semantic colours** (`destructive`, `warning`, `success`, `star`) are only for their meaning.
  - Pair them with an icon or words, because colour alone isn't enough.
  - Destructive actions are outlined or text in menus. They are filled only in the final confirmation.
- **Keep meaningful colour:**
  - the preset glyph colours (`ListGlyph`)
  - list and type colours
  - badge art
  - pin types
- **Don't turn icons black or every element green.**

## Surfaces and shape

- **Flat by default.** Cards have no shadow, only a hairline (`border-border/80`). Shadows are only for
  things that float (sheets, menus, popovers, map controls).
- **No nested cards.** Put content on the page, separated by spacing and dividers. Use a card for:
  - a photo
  - a group of settings rows (`SettingsGroup`)
  - a form grouped as one unit
- **No gradients, glows, blobs or frosted glass.** Headers, tab bars and sticky section headings are
  solid `bg-background`.
- **No pills for plain facts.** Put audience, status and "Official" on the meta line as words with a
  small icon. Pills (chips) are for things you can tap.
- **Radii:**
  - 10 px for controls
  - 12 px for cards and tiles
  - 14–16 px for sheets
  - `rounded-full` only for chips, avatars and the floating button

## Components

| Need | Use |
|---|---|
| Primary action | `<Button>` (green, 44 pt) |
| Secondary action | `<Button variant="secondary">` (beige) or `variant="outline"` |
| Quiet header action | `<Button variant="ghost">` with green text (`text-primary`) |
| Icon action | `<Button variant="ghost" size="icon">`. Always 44×44 with an `aria-label`. Don't shrink it with `h-8 w-8`; draw a smaller visual circle inside if needed. |
| Statuses (≤3) | `StatusSegments` (one line, inline count, green when selected) |
| Statuses (>3), categories, filters | `Chip` (beige, green when selected, 44 pt hit area) |
| Tabs | `Tabs` / `TabsList` / `TabsTrigger` (beige track, green selected) |
| Grid or list switch | `ListViewToggle`; the Lists hub uses `lib/hubView.ts` (grid by default, stored on the device) |
| Rows of items | `ItemRow`, `RestaurantListRow`: divided rows, 60 pt or taller, `type-item-name` + `type-meta` |
| Photo cards | `RestaurantCard`, `CustomListItemCard`: 2:1 image or a quiet placeholder, no hover shadow |
| Settings | `SettingsGroup` + `SettingsRow` (56 pt rows, green icon, chevron when it opens a screen) |
| Empty states | An icon (muted, 28 pt), one `type-section` line, one sentence, at most one filled action |
| Errors | `type-section` title, one plain sentence, an outline "Try again" button. Never show zero as if it were data. |
| Editors | `CompactEditor` (CP15.1): fixed Cancel/Save, sentence-case `type-label` labels, green Save. No long scrolling forms. |

## Layout and touch

- Use the 4 pt grid; page sides are 16 pt.
- Every interactive element has an **effective hit area of at least 44×44 pt**:
  - Grow the hit area, not the icon: `::after` extensions on chips and segments, padding with negative
    margins on inline text buttons, and a 44 pt button around a smaller visual circle.
- Keep the content clear of the floating Add button and the tab bar (`pb-24` on phones).
- Long names wrap to two lines (`line-clamp-2 [overflow-wrap:anywhere]`). Metadata truncates with an
  ellipsis.

## Appearance and accessibility

- **Light and dark follow the system appearance**, including while the app is open (`lib/appearance.ts`).
  Design and check every new screen in both.
- **Contrast:** text pairs must meet WCAG AA (4.5:1), and icons and outlines 3:1. If you add a token,
  add its pair to `tests/designSystem.test.tsx`.
- **iOS text size** scales the rem-based type, up to 130%. Test new screens at 130%: no horizontal
  overflow, and no clipped text.
- **Focus:** a green `ring`. Keep `aria-label`s on icon buttons. Keep screen-reader text when a visual
  shortens words (e.g. "3 of 12 badges unlocked").
- **Motion:** only the existing pressed feedback. New motion belongs to CP20, CP21 and CP23.

## Writing

- Sentence case. Plain words. No promotional filler ("Discover amazing…").
- Keep privacy, safety, confirmation and error text, and say it once.
- Don't add a subtitle under a page title unless it says something the screen doesn't.

## Checking a change

```bash
npm run build:demo
node scripts/preview/design-compare.mjs --out /tmp/shots --viewports phone,small --themes light,dark
node scripts/preview/editor-fit.mjs              # compact editors: no scroll at 390×844, Save visible
npx vitest run tests/designSystem.test.tsx
```
