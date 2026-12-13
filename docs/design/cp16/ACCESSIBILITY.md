# CP16B accessibility results

| Area | Result | Evidence |
|---|---|---|
| **Colour contrast** | Every important pair meets WCAG AA in light and in dark: text ≥ 4.5:1, icons and outlines ≥ 3:1. The lowest text pair is success on its surface (5.37). | `DESIGN_TOKENS.md` §3. `tests/designSystem.test.tsx` computes 28 pairs from the actual HSL values in `index.css`. |
| **Colour is never the only signal** | <ul><li>Selected tabs and segments: green text, a heavier weight and an outline.</li><li>Chips: filled.</li><li>Status: words with an icon.</li><li>Pins: different glyphs as well as different colours.</li><li>Errors: a title and text.</li></ul> | Screens in `screens/` |
| **Touch targets** | Effective hit area ≥ 44×44 pt on every measured phone screen (274 of 276 shots; the other 2 are the desktop-only type sidebar). Icons were not enlarged: the hit areas were. | `VISUAL_TESTS.md` |
| **Larger text** | The type scale is rem-based. At 130%: 0 overflow, 0 clipped text, 0 small targets, and the editors stay usable with Save visible. iOS Dynamic Type is wired in through `-apple-system-body`, capped at 130%, but is **unverified on a device**. | `VISUAL_TESTS.md`, `NATIVE_VERIFICATION.md` |
| **Focus** | Every button, input and tab keeps `focus-visible:ring-2 ring-ring`, and the ring is now brand green (sage in dark). | `button.tsx`, `tabs.tsx`, `input.tsx` |
| **Keyboard** | No interaction was changed to pointer-only. The hub view toggle, the Profile rows (`SettingsRow`) and the restaurant rows are real buttons or `role="button"` with Enter/Space. | Code, tests |
| **Screen-reader labels** | <ul><li>Every icon button has an `aria-label`. Added for the My Restaurants actions (Surprise me, Modify/Done with `aria-pressed`, Export PDF) and for the hub toggle ("Show lists as rows" / "…as a grid").</li><li>Status tabs read "To Go, 5".</li><li>The Achievements summary keeps the full sentence for screen readers ("9 of 12 badges unlocked").</li><li>The shared-list privacy note keeps "Only the two of you can see this list".</li><li>Ratings read "Rated 9/10".</li></ul> | `tests/achievements.test.tsx`, `tests/sharedListParity.test.tsx`, `tests/designSystem.test.tsx` |
| **Dark mode** | A designed palette, not an inversion. It follows the system appearance live, including when returning from the background. | `tests/designSystem.test.tsx` |
| **Reduced motion** | Unchanged: the global reduced-motion rule still applies, and no new motion was added. | `index.css` |
| **Safe areas** | Unchanged: `pt-safe`, `pb-safe` and the tab-bar padding. The dark background paints from the first frame. Device check pending. | `NATIVE_VERIFICATION.md` |
