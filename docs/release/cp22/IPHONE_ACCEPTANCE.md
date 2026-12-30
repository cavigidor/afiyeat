# CP22B — My World: physical iPhone acceptance (mandatory)

**The globe is not approved for release until every item below passes on a physical iPhone, in the native app build of the cumulative release candidate.**

Browser checks (`npm run globe:check`) ran in software-rendered Chrome. They prove behaviour, not iPhone frame rates or memory.

## Setup

- At least one recent iPhone, plus the oldest iPhone the release supports if one is available.
- Real account(s) with Travel, Restaurants and Coffee Beans items.
- A second account for the switching test.
- Measure with Xcode → Debug Navigator (CPU, Memory, GPU) and Safari Web Inspector → Timelines (frames), with the phone attached.

For every test, record the device, iOS version, terrain detail setting (Standard is the phone default), and pass/fail with notes.

| # | Test | Pass when |
|---|---|---|
| 1 | **Rotation:** drag slowly and quickly in all directions, then flick | It follows the finger with no visible stutter, coasts briefly after a flick and stops by itself. Aim for ~60 fps; record the Safari Timelines frame rate while dragging. |
| 2 | **Pinch to zoom** in and out, inline and expanded | Zoom is smooth and centred. At closest zoom the relief is sharp enough at Standard, and visibly sharper at High. |
| 3 | **Scrolling past the inline globe:** start vertical swipes on the globe | The page scrolls and the globe doesn't turn. A horizontal swipe turns it. Pinch works inline. |
| 4 | **Expanded globe:** open it, drag, pinch, tap a country, close | Every gesture belongs to the globe, Close returns to the page, and the view is kept. |
| 5 | **Country selection:** tap large countries, islands (Japan, Indonesia, Fiji), and microstates through Search (Vatican City, Monaco, Malta) | The right country is selected each time. Details show the right counts, and the items open the right records. |
| 6 | **Colour changes:** all six colours, a custom colour, Reset | Changes are instant with no reload, and stay distinguishable from the land in light and dark. The colour persists after relaunch. |
| 7 | **Terrain detail:** switch Standard ↔ High several times | The view stays where it is, and the category and colour are kept. In Xcode, memory steps up for High and back down for Standard, not up each time. |
| 8 | **Frame responsiveness and memory** | Record the app's memory with My Passport open (Standard and High) and after closing it. No memory warnings, and no WebGL context loss during normal use. |
| 9 | **Repeated opening and closing:** open My Passport and go back, 20 times | Memory returns to about its starting level, the globe appears each time, and nothing slows down. |
| 10 | **Backgrounding:** with the globe open, background the app (Home), wait 1 minute and return; lock and unlock the phone; get a call or open Control Centre mid-drag | No drawing while backgrounded (Xcode GPU at 0). The same view on return. An interrupted drag selects nothing, and the next tap works. |
| 11 | **Context recovery:** open several heavy apps, then return to Afiyeat with My Passport open | Either the globe is intact, or it shows "Restoring the globe…" and comes back at Standard. After repeated losses, the country list appears instead and keeps the counts and details. |
| 12 | **Real experience updates:** mark a Travel item Visited; set it back to Planned; change its Country; delete it; delete one of two copies of a place; add a new visited place | Each change shows on the globe and in the counts shortly after you return to My Passport, without a restart and without moving the camera. |
| 13 | **Account switching:** with My World open on account A (a country selected), sign out and sign in as B | B sees only B's countries, with no selection or details from A and a fresh camera. Then sign back in as A: A's countries return, and B's never show. |
| 14 | **Light / dark** (switch in Control Centre with the globe open) | The page, sheets and controls follow the setting while the globe keeps its own colours. No white flash. |
| 15 | **Reduce Motion** (Settings → Accessibility → Motion) | No fly-to animation (it jumps there) and no fling. Everything else works. |
| 16 | **VoiceOver basics** | The globe announces its summary. "Find a country" and the country list are fully usable; every country and its items can be reached without the globe. |

Any failure blocks release of My World. If 1, 8 or 11 fails at Standard, raise it with the PM before considering GPU-compressed textures.
