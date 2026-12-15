# CP23B: native motion, physical iPhone acceptance

These checks are part of the cumulative physical iPhone test of the release candidate, in the native app build.

The browser checks (`npm run motion:check`) ran in desktop Chrome. They prove behaviour, timings and cancellation. They do not prove iPhone smoothness, frame rate or haptic feel.

## Setup

- At least one recent iPhone, plus the oldest supported iPhone if one is available.
- A real account with a personal list (at least six items, some with photos) and a shared list with a second account.
- A second account, for the account-change test.
- Frames: Safari Web Inspector → Timelines with the phone attached.
- Record the device, iOS version and pass/fail with notes for every test.

## Checks

| # | Test | Pass when |
|---|---|---|
| 1 | **Forward and back navigation:** Lists → a list; Profile → My Passport and → Achievements; Search → a profile; Picks → a collection. Go back each time with the in-app back button. | Forward pushes in from the right and back returns from the left. Both feel immediate and never wait for the animation. There is no flicker or blank frame. The iOS edge swipe does nothing unusual (it is not enabled in this build). |
| 2 | **Rapid bottom-tab switching:** tap Explore → Lists → Activity → Profile → Lists as fast as possible, then tap a list. | Each tab appears at once with a brief fade, never a slide. The final screen is fully visible and takes the next tap. Nothing is left half-transparent or offset. |
| 3 | **Scroll preservation:** scroll Lists and Explore partway, switch tabs, open a list and come back. | Each tab returns to where it was left. Filters and the selected category are unchanged. |
| 4 | **Segmented controls:** Lists Mine/Shared; a list's status segments; Grid/Rows; My World's categories; the editor's segments. | The highlight slides between options. Text never moves or reflows. Rapid taps end on the last choice. |
| 5 | **Sheet opening and dismissal:** open an item; dismiss it by tapping outside and by swiping down; open several items quickly. | It rises smoothly and falls away naturally, with no bounce. A sheet that is closing can't be tapped. No stale sheet or backdrop remains. |
| 6 | **Privacy on dismissal:** with a shared item open, have the other member remove you from the list (or delete the item). Separately, sign out with an item sheet open. | The item disappears at once, never sliding away with its content. Nothing of it shows after returning. |
| 7 | **Compact editors and keyboard:** + to add; an item's Edit. Type, open the keyboard and dismiss it, open secondary pages (Notes, Details) and come back. Add a photo and watch its progress. Save once with flight mode on (it fails) and once with it off. Cancel with unsaved changes, then open and close the editor five times. | The editor rises with the same size as before, and Save stays visible above the keyboard. Secondary pages slide and keep what was typed. Photo progress shows. A failed save keeps the editor open with everything typed. The unsaved-changes question still comes first. Focus returns to the screen after closing. Safe areas are respected on Face ID iPhones. |
| 8 | **Confirmed completion feedback:** move an item to its done status (Tried, Visited…), on a personal list and on a shared list with a renamed done status. Repeat with flight mode on. Have the other member complete an item while you watch. | On a confirmed save the done status gives one brief check and one success haptic. With flight mode on there is no check and no haptic, only the error. Another member's change produces no feedback on your phone. |
| 9 | **Native haptics:** item completion, achievement unlock, delete. | Each gives exactly one appropriate haptic, never doubled or late. |
| 10 | **Reduce Motion:** turn it on in Settings → Accessibility → Motion, before launching and again while the app is open (switch apps mid-navigation). | Nothing slides or scales. Screens and sheets change at once, and indicators jump. Turning it on mid-transition leaves the screen fully shown and usable. Turning it off restores motion without a restart. |
| 11 | **My World compatibility:** open My Passport → My World; rotate, pinch, switch categories, open Globe appearance, switch Standard ↔ High; leave and return. | The globe behaves exactly as in CP22 (see `docs/release/cp22/IPHONE_ACCEPTANCE.md`): no reload, the camera is kept, gestures are unaffected, and there is no extra memory growth from the UI motion. |
| 12 | **Light and dark:** repeat 1, 5 and 7 in each appearance, and switch appearance in Control Centre mid-use. | Indicators, sheets and backdrops look right in both. There is no flash. |
| 13 | **Overall responsiveness:** use the app normally for 5 minutes. | Nothing ever waits for an animation. Taps respond immediately, and nothing feels slow or decorative. Note any stutter with the Timelines frame rate. |

Any failure in 5, 6, 8 or 10 blocks the release of the motion changes. Other failures go to the PM with notes.
