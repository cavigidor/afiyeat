# CP23: native-feeling motion

- **CP23A** (`cp23/motion-preview`, ee9b10e): the proposed system and an interactive preview.
- **CP23B** (`cp23/native-motion`): the system is the app's permanent behaviour, with the three PM corrections below.

Device checks are in `IPHONE_ACCEPTANCE.md`.

## Open the preview

```
npm run design:preview -- --motion
```

The app runs with its production motion on demo data. The panel (bottom right) has:
- Reduce Motion, which simulates the system setting and can be switched mid-animation;
- Slow ×5, for inspection only;
- Light / Dark;
- shortcuts to each flow.

None of the panel, its simulated settings, slow playback or the demo's failure simulation exists in production builds.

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

**Approach.**
- Easing is ease-out for entrances and ease-in for exits, with an iOS sheet curve and one restrained spring for chip selection.
- Only transform and opacity are animated, and nothing loops. There is no `transition: all` and no new dependency.
- JS motion uses the Web Animations API, and every animation it starts is registered so it can be settled.

**What moves.**
- **Screens.** A forward push enters 28 px from the right, and back reverses it. Direction comes from the history position, so the hardware/browser back button works. A screen with fixed parts only fades. Only the incoming screen animates.
- **Tabs.** A 120 ms fade, with no remount, so scroll and state are kept. The first screen, redirects and an account change never animate.
- **Selection.** Segmented controls have a sliding indicator, which leaves no lasting style on its control. Chip rows give the new choice a small spring settle. Text and layout never move.
- **Sheets, dialogs, menus, editors.**
  - Sheets rise on the iOS curve and leave faster. Dialogs fade and scale from 0.96. Menus grow from their trigger. Compact editors rise like sheets and keep their CP15.1 size, Save, keyboard and focus behaviour; their subpages push and pop.
  - A surface on its way out takes no touches and is `inert`, so it is out of the focus order and hidden from VoiceOver.
- **Lists.** A filter change fades the list once, with no remount. One to three newly added rows rise in. Removal is instant.
- **Feedback.** Toast checks pop. Achievement cards and badges settle with no spin. Progress bars grow in. The Surprise Me result settles.

## PM corrections (CP23B)

1. **Privacy-safe sheet dismissal** (`ItemSheet`).
   - Only a dismissal the person chooses (tap or swipe away, Escape, Edit) keeps a snapshot of the item, so the sheet can slide away showing what it showed.
   - The snapshot is checked on every render. It is dropped at once, taking the sheet with it, if the item is deleted, the list can no longer be read (access revoked or a permission check failing), or the account changes or signs out.
   - It is released when the exit ends or is interrupted (reopened, or a fallback timer), so no details or signed photo links linger.
   - An item that disappears for any other reason has no snapshot and goes at once. Under Reduce Motion nothing is kept.
2. **Completion feedback** (`useCompletionFeedback`).
   - Fired by the move that caused it, after the save is confirmed, once.
   - Never while pending, after a failure, on a background refresh, or for another member's change.
   - "Done" is decided by the existing semantics (`statusCountsAsDone`): a shared status's `meaning`, or a personal status's name via `isDoneStatus`. It is never decided by position, so renamed, reordered and custom statuses work.
   - Moving from one done status to another is not a new completion.
   - Timers are cancelled when the item changes or the screen or account goes away. Achievement rules are unchanged.
3. **Live Reduce Motion.**
   - The system setting is followed while the app runs (a `prefers-reduced-motion` change listener).
   - When it turns on, every running JS animation is settled at its final state, indicators jump, and the CSS safety net makes sheets and dialogs instant. Controls stay usable.
   - Running animations are also settled when the app is backgrounded, on every route change, and on an account change.

## Verification

- Unit tests:
  - `tests/motion.test.tsx`: 20 tests.
  - `tests/motionCorrections.test.tsx`: 22 behavioural tests covering the three corrections, including permission failures while opening, displaying and dismissing.
  - Full suite: 95 files, 1590 tests.
- Typecheck is clean. Lint has 0 errors and 24 warnings (unchanged).
- `npm run motion:check` (after `npm run build:demo`): **41/41**, at the production default (no preview panel).
  - Navigation, tabs, rapid navigation and scroll.
  - Indicators and chips.
  - Sheets: timing, inert while leaving, focus returned.
  - Completion: failed and confirmed saves.
  - Editor: subpages, a failed save keeps the input, discard, repeated open and close.
  - Deleting the open item.
  - Celebration, Surprise Me and My World.
  - Reduce Motion at launch and switched live, mid-push, and off again.
  - Requests.
  - 320 px light and 390 px dark.
- `npm run globe:check`: 55/55. The globe keeps the same renderer and camera, and terrain does not reload.
- Desktop Chromium measurements (not a device claim):

  | Measurement | Result |
  |---|---|
  | Push | 260 ms |
  | Tap to new screen | ~45 ms |
  | Sheet in / out | 320 / 240 ms |
  | Rapid navigation | Settles on one tappable screen |

- Production bundle against 820eadd:

  | | Change |
  |---|---|
  | JS | +9.4 kB raw, +3.8 kB gzip |
  | CSS | +4.6 kB raw, +0.8 kB gzip |

  Against CP23A, JS is +0.7 kB gzip and CSS −0.1 kB gzip.

Screenshots: `lists-320-light.png`, `lists-390-dark.png`.

## Limitations

- Smoothness, frame rate and haptic feel on an iPhone are unverified; see `IPHONE_ACCEPTANCE.md`.
- The interactive iOS edge-swipe back gesture is not part of this checkpoint (it is not enabled in the Capacitor shell).
- The in-browser request comparison counts server requests. The demo's data calls are answered inside the page, so "no extra data requests" rests on the motion code making none, which the unit tests and code review confirm.
- Photo upload progress during editor motion is covered by the existing CP20 tests and the device checklist, not re-driven in the browser run.
