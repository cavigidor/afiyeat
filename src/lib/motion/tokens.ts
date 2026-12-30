// CP23: Afiyeat's motion tokens - one place for every duration and curve. The same values exist as CSS
// variables (index.css, `--m-*`) for CSS-driven motion; JS-driven motion (Web Animations API) reads them
// here. Durations are starting points, not a rule that every interaction must last this long.

export const DURATION = {
  /** A finger going down: immediate and small. */
  press: 90,
  /** The finger lifting: a little slower, so the release is felt. */
  pressRelease: 180,
  /** Small state changes (a check appearing, a field revealed). */
  small: 160,
  /** Category, filter and segmented-control changes. */
  filter: 200,
  /** Moving to a deeper screen and back. */
  nav: 260,
  /** Switching bottom tabs: must feel immediate. */
  tab: 120,
  /** Sheets: in, out. */
  sheetIn: 320,
  sheetOut: 240,
  /** Dialogs: in, out. */
  dialogIn: 220,
  dialogOut: 160,
  /** Menus and popovers: in, out. */
  menuIn: 160,
  menuOut: 120,
  /** A confirmed save or completion acknowledged. */
  confirm: 360,
  /** Celebrations (badge unlocks, Surprise Me reveal): a touch more expressive. */
  celebrate: 420,
} as const;

export const EASE = {
  /** Entrances: quick start, gentle landing. */
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  /** Exits: leave without lingering. */
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  /** Things that move from one place to another (indicators). */
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  /** iOS-like sheet curve. */
  sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
  /** A restrained spring: a hint of overshoot, never a bounce. */
  spring: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
} as const;

/** How far a screen travels when it enters (a hint of the push, not a full-width slide). */
export const NAV_OFFSET_PX = 28;

export type DurationName = keyof typeof DURATION;
