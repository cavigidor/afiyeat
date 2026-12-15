# CP23A: native-feeling motion (preview)

Branch `cp23/motion-preview`, based on `cp22/my-world` @ 820eadd. **Production behaviour is unchanged.** All proposed motion is behind `proposedMotion()`, which is a constant `false` outside the demo build, and CSS scoped to `html[data-motion="proposed"]`, an attribute that only the demo preview sets. CP23B would switch it on.

## Open the preview

```
npm run design:preview -- --motion
```

The panel (bottom right) has: Current/Proposed, Reduce Motion, Slow ×5 (for inspection only), Light/Dark, and shortcuts to each flow. All screens are the real app components running on demo data.

## Motion system

| Token (`src/lib/motion/tokens.ts`, mirrored as `--m-*` in CSS) | ms |
|---|---|
| press / release | 90 / 180 |
| small state change | 160 |
| filter / indicator | 200 |
| navigation push / back | 260 |
| tab switch (fade) | 120 |
| sheet in / out | 320 / 240 |
| dialog in / out | 220 / 160 |
| menu in / out | 160 / 120 |
| confirmed save / celebration | 360 / 420 |

Easing: ease-out for entrances, ease-in for exits, an iOS sheet curve, and one restrained spring for chip selection. Only transform and opacity are animated, and nothing loops. There is no `transition: all` and no new dependency: the system uses the Web Animations API (each new animation cancels the previous one on the same element) plus the existing `tailwindcss-animate`.

### What moves

- **Screens.** A forward push slides the incoming screen 28 px from the right; back reverses that. Direction comes from history position, so the hardware/browser back button works. A screen with fixed parts only fades. Bottom tabs use a 120 ms fade with no remount, so scroll and state are kept. The first screen, redirects and an account change never animate.
- **Selection.** Segmented controls (Lists Mine/Shared, Grid/Rows, item status, ≤3 status filters, My World tabs, editor segments) have a sliding indicator. Chip rows (Explore, status, category, Picks, Surprise types) give the newly chosen chip a small spring settle. Text and layout never move.
- **Sheets, dialogs, menus.** Sheets rise on the iOS curve and leave faster on ease-in. Dialogs fade and scale from 0.96. Menus grow from their trigger. Surfaces that are leaving take no touches.
- **Compact editors.** They rise like sheets, keeping their CP15.1 size, Save button, keyboard, focus and typed input. Subpages push and pop 16 px. There is no swipe-to-dismiss.
- **Lists.** On a filter change the list fades once and is not rebuilt. One to three newly added rows rise in. Loads, refreshes and first renders do not animate.
- **Feedback.**
  - Completion is acknowledged only after the save is confirmed (check pop plus the existing success haptic). CP20 pending, failed and offline behaviour is unchanged.
  - Toast success icons pop.
  - "More details" reveals with a short drop.
  - Achievement cards and badges settle with no spinning. Progress bars grow in.
  - The Surprise Me result card settles.
- **Reduce Motion.** With the system setting or the panel toggle on, nothing slides or scales and durations are effectively zero.

## Verification

- Unit tests: `tests/motion.test.tsx`, 19 passing. The full suite passes: 94 files, 1567 tests.
- Typecheck is clean. Lint has 0 errors and 24 warnings, the same as before.
- Real-browser acceptance: `npm run motion:check` (after `npm run build:demo`), **33/33**.
  - It covers every flow above in Current, Proposed and Reduce Motion.
  - It checks request counts, which are equal in Current and Proposed.
  - It covers 320 px light and 390 px dark.
- Globe regression: `npm run globe:check`, no failures. My World keeps the same canvas and camera, and terrain does not reload.
- Measured in desktop Chromium (not a device claim):

  | Measurement | Result |
  |---|---|
  | Push duration | 260 ms |
  | Tap to new screen | ~45 ms |
  | Sheet in / out | 320 / 240 ms |
  | Rapid four-step navigation | Settles to a single, tappable screen |

- Bundle against 820eadd, production build:

  | | Change |
  |---|---|
  | JS | +7.8 kB raw, +3.2 kB gzip |
  | CSS | +5.8 kB raw, +0.9 kB gzip |
  | Preview panel | Demo-only chunk (3.8 kB); its strings are absent from production |

Screenshots: `lists-320-light.png`, `lists-390-dark.png`.

## Limitations

- Feel and frame rate on an iPhone are unverified. Every measurement comes from desktop Chromium.
- The iOS edge-swipe back gesture is not enabled in the Capacitor shell, so there is no conflict today. Enabling it later would need an interactive (finger-driven) transition, which is not part of this work.
- Only the incoming screen animates. The outgoing screen is replaced at once, with no cross-screen shared-element motion.
- Removing a row is immediate rather than animated, so nothing waits on an exit.
- Chip rows with more than three options use the settle effect rather than a sliding indicator, because those rows scroll and wrap.
