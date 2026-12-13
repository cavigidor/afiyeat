# CP16B: what still needs checking on a real iPhone

Everything in CP16B was built and tested in browsers: headless Chromium for the screenshot runs, and
jsdom for the unit tests. **None of it has been run on an iPhone or in the iOS Simulator.** As briefed,
no native build was prepared. The items below need a device (or the Simulator) once a native build is
authorised.

## Needs a native build first

These are configuration changes that only reach the app at the next `npx cap sync ios` and Xcode build:

| Change | File | Note |
|---|---|---|
| Native window and splash background `#F7F5F3` → paper `#FCFAF5` | `capacitor.config.ts` | Light mode only. The generated `ios/App/App/capacitor.config.json` still says `#F7F5F3` until the sync. |
| Font preload `<link>` in `index.html` | `vite.config.ts` | Applies to any new web bundle. |

**Dark mode on a cold launch.** The native window colour is static (`#FCFAF5`). In dark mode the web
layer paints `#121412` from its first frame (the inline style and script in `index.html`). The splash
screen and the moment before the WebView paints will still be light.
- Making them follow dark mode needs native work: a dynamic `UIColor` for the window and WebView
  background, and a dark splash asset.
- That needs a native build, so it was not done. Recommended for CP20 (loading) or a small native
  follow-up.

## To verify on the device

1. **Light/dark follows Settings → Display & Brightness.** Check it:
   - at launch
   - when switching while the app is open (Control Centre)
   - after returning from the background

   WKWebView reports `prefers-color-scheme` from the system, and `src/lib/appearance.ts` listens for
   changes and re-checks on `appStateChange` and `visibilitychange`.
2. **Status bar.** The glyphs should be dark in light mode and light in dark mode (`StatusBar.setStyle`).
   With `UIViewControllerBasedStatusBarAppearance = true` in Info.plist this should work as with the
   existing call. Confirm the glyphs flip when the appearance changes while the app is open.
3. **Safe areas.** The notch area and the home-indicator area should show the page colour in both modes.
   Sheets and dialogs should reach the bottom edge without a light strip.
4. **Rubber-band overscroll** at the top and bottom of long screens in dark mode: does a light strip show?
   It shouldn't, because `overscroll-behavior: none` is set and the page background is dark. If it does,
   the native WebView background colour is the fix (native work).
5. **Map in dark mode.** Explore and the list maps set MapKit JS `colorScheme` to dark. The real map
   tiles and the Apple logo have never been seen in dark here; the demo map is a stand-in.
6. **Text size (Dynamic Type).**
   - iOS WebKit exposes the system text size through `font: -apple-system-body`. The app reads it and
     scales the whole interface (rem), capped at 130%.
   - This cannot be tested in a desktop browser. **Its effect on a device is unverified.** Check it at
     the default size, at Large, and at an accessibility size: the app should grow up to 130% and stop.
   - If WKWebView doesn't report the size in this configuration, the fallback is a small native bridge
     that passes `UIFontMetrics` to the web layer. That needs a native build.
   - The browser emulation at 130% was measured (see `VISUAL_TESTS.md`).
7. **Fonts.**
   - Host Grotesk renders on the first screen without a visible swap, and Turkish characters display
     correctly (ğ ş ı İ ç ö ü).
   - Sign-in and sign-up are still Poppins.
   - With the phone in flight mode the fonts still load, because they are bundled.
8. **Touch targets** feel right with a thumb on the smallest supported phone (iPhone SE), especially:
   - the chips
   - the status segments
   - the My Restaurants toolbar
   - the Profile rows
9. **VoiceOver:** check the hub view toggle ("Show lists as rows" / "…as a grid"), the status segments
   ("Want to Try, 3"), and the Achievements summary ("9 of 12 badges unlocked").
10. **Apple and Google sign-in buttons** look unchanged (they were not edited).
