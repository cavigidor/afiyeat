# CP21B — native launch: findings and minimal changes (not implemented)

CP21A adds the app-rendered part of the opening (`src/components/layout/LaunchReveal.tsx`), switched on
only in the demo's launch preview. The native layer still shows the old launch. These are the
smallest native changes that let the window, launch screen, splash, WebView and overscroll all match
the current system appearance, so the reveal can be switched on for the iPhone app.

## What's there today

| Piece | Where | Today | Problem |
| --- | --- | --- | --- |
| Launch screen | `ios/App/App/Base.lproj/LaunchScreen.storyboard` | Full-screen `UIImageView` with the `Splash` image, `scaleAspectFill`, background `systemBackgroundColor` | The image is Capacitor's default placeholder (a small blue mark on white, `Splash.imageset`, 2732², no dark variant). Background is pure white or black, not paper `#FCFAF5` / `#121412`. |
| Splash plugin | `capacitor.config.ts` → `SplashScreen` | `launchAutoHide: false`, `launchShowDuration: 1200`, `backgroundColor: '#FCFAF5'` | The plugin re-shows the same storyboard (`launchStoryboard`) over the web view until `SplashScreen.hide()`. Its colour is static, so it's light in dark mode. |
| Window / WebView | `capacitor.config.ts` → `backgroundColor`, `ios.backgroundColor` | `#FCFAF5` (static) | `CAPBridgeViewController.webView(...)` copies this into `webView.backgroundColor` and `scrollView.backgroundColor`, so dark mode shows a light flash before the first paint and light rubber-band areas. The generated `ios/App/App/capacitor.config.json` still says `#F7F5F3` until the next `cap sync`. |
| Bridge controller | `ios/App/App/AfiyeatNativeAuth.swift` → `AfiyeatBridgeViewController` | Registers the auth plugin only | No appearance handling. |
| App appearance | `index.html` (inline), `src/lib/appearance.ts` | The web layer follows `prefers-color-scheme` from its first paint, and the status bar follows it too | Correct. Only the native layers lag behind. |
| Splash hand-over | `src/App.tsx` → `NativeLaunchGate` | Hides the splash when the session check is done (4 s failsafe) | With `LaunchReveal` the hand-over happens as soon as the overlay has painted. |
| Info.plist | no `UIUserInterfaceStyle` | Follows the system | Correct; leave it. |

## Minimal CP21B changes

1. **One dynamic colour.** Add `Assets.xcassets/LaunchBackground.colorset`: Any `#FCFAF5`, Dark `#121412`.
2. **Plain launch screen (Stage 1).** In `LaunchScreen.storyboard`, replace the image view with a plain `UIView` whose background is the named colour `LaunchBackground`. No image, no logo. Remove the now-unused `Splash.imageset`, or leave it unreferenced.
3. **Splash plugin.** It reuses that storyboard, so it matches automatically. Remove its static `backgroundColor` from `capacitor.config.ts`, and keep `launchAutoHide: false`. `LaunchReveal` hides it on its first painted frame, and the 4 s failsafe stays in the overlay.
4. **Window, WebView and overscroll.** In `AfiyeatBridgeViewController.capacitorDidLoad()` (it runs after Capacitor has applied the static config colour), set the following to `UIColor(named: "LaunchBackground")`:
   - `view.backgroundColor`
   - `webView?.backgroundColor`
   - `webView?.scrollView.backgroundColor`

   Named colours re-resolve when the appearance changes, so overscroll follows light/dark while the app is open. Then remove `backgroundColor` / `ios.backgroundColor` from `capacitor.config.ts`, so there's a single source.
5. **Switch the reveal on for the app.** In `launchRevealEnabled()`, return `isNative()` (keeping the demo branch). Nothing else in the web layer changes.
6. **Sync and verify on a device** (`npx cap sync ios`). Check:
   - a cold launch in light and dark: no white or light flash, no placeholder image;
   - the logo only when the session check is slow, and Reduce Motion on (no fades);
   - offline (Airplane Mode) and Network Link Conditioner "Very Bad Network";
   - returning from the background and signing in: no replay;
   - a notification tap and a universal link on cold launch: they open the right screen;
   - rubber-band overscroll at the top and bottom in both appearances.

No other native code, plugins or project settings need to change.

## CP21B — implemented

Steps 1–5 are done on `cp21/native-launch`: the LaunchBackground colour asset, a plain launch storyboard (Splash.imageset removed), the window/view/web view/overscroll backgrounds, no static colours in capacitor.config.ts, and LaunchReveal on when `isNative()`. The splash is hidden after two animation frames (the reveal overlay has actually been painted).

Session recovery: AuthContext reports `sessionCheck` (checking / ready / stalled / failed). A returned error, a rejection or a throw is `failed`; no answer after 4 s is `stalled`. Neither signs out or discards the stored session, and `loading` stays true. SessionGate (inside the router, after the link and notification routers) shows a recovery screen with Try again in place of the app. Late valid answers are accepted.

Step 6 (`npx cap sync ios`, an Xcode build and an on-device check) is pending: there is no Xcode in the build environment. It belongs with the cumulative iPhone test.
