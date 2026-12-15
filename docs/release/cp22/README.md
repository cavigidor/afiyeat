# CP22 — My World topographic globe

**Launch on the Mac:**

```bash
git fetch origin && git checkout cp22/my-world && npm ci && npm run design:preview -- --globe
```

This opens My Passport in the demo with **My World** at the top. The data is synthetic and labelled as such.

**Preview panel** (bottom left, "Show"):
- synthetic data sets: Empty, Limited, Substantial, Incomplete data;
- Light / Dark;
- Reduce Motion;
- No WebGL (list fallback);
- Lose context;
- Remount ×10;
- live measurements.

Production builds contain none of this: the preview module resolves to an empty stub outside the demo (`vite.config.ts`).

**Checks in a real browser:** `npm run build:demo && npm run globe:check`. On a Mac this uses Google Chrome. Pass `--headed` to watch and `--shots <dir>` for screenshots.

## Architecture

- **`src/components/globe/GlobeRenderer.ts`:** a framework-free Three.js renderer.
  - **Scene:**
    - one 160×80 sphere (25k triangles);
    - one `ShaderMaterial` (`globeShader.ts`) that draws terrain, sea, completed-country tint and selection in a single pass;
    - borders as `LineSegments`;
    - markers for tiny highlighted countries as `Points`.
    - Three draw calls in all.
  - **Light:** fixed to the viewer, a studio light from the upper left. The globe turns under it, so the relief always reads.
  - **Highlighting:**
    - Completed countries are entries in a 512×1 palette texture indexed by the ID texture. Changing category, colour or selection rewrites a few bytes; nothing is rebuilt or reloaded and the camera doesn't move.
    - The tint replaces only the albedo. Normals, occlusion, coastal shadow and lighting stay, so mountains remain visible inside highlighted countries.
    - Bilinear sampling of the four nearest IDs, sharpened at the midpoint, gives smooth boundaries that follow the real shapes.
  - **Picking:** an analytic ray–sphere hit, then a lookup in the decoded ID texture (decoded on the first tap).
  - **Input:**
    - Pointer events with tap-vs-drag (8 px, 450 ms, measured on input timestamps).
    - Fling inertia from coalesced pointer samples, capped at about 70° of coast. Reduce Motion: no inertia and no flights.
    - Pinch and ctrl+wheel zoom; arrow and +/− keys.
    - **Inline on the page:** `touch-action: pan-y`, so vertical swipes scroll the page, and a plain wheel scrolls too. **Expanded view:** `touch-action: none`, so every gesture belongs to the globe.
  - **Rendering lifecycle:**
    - Draws only when something changes; idle means zero frames.
    - Pauses when the app is in the background (`visibilitychange`) or the globe is off-screen (`IntersectionObserver`).
    - Device pixel ratio is capped at 2. It drops in 0.25 steps (to a minimum of 1) if the median frame exceeds 22 ms; the globe itself is never simplified or replaced.
    - Frees every texture, geometry, material, listener and observer on dispose and releases its WebGL context.
  - **Failures:**
    - A lost context makes `GlobeCanvas` rebuild the globe on a fresh one with the same view, from cached images.
    - No WebGL 2, or shaders that won't compile, show the accessible country list instead.
- **`GlobeCanvas.tsx`:** the lazily loaded React wrapper, holding Three.js and the assets. It creates the renderer once per mount and keeps the camera across remounts.
- **`MyWorld.tsx`:** the section.
  - Travel / Cuisines / Coffee origins tabs, each with its own count.
  - The globe (about 78 vw tall, with an expanded full-screen view).
  - Highlight colour: six swatches plus custom, reset, saved on the device (`lib/globe/highlightColor.ts`).
  - Search and the full country list (`places.ts`), which is also the accessible route in.
  - A half-height country details sheet with completed and saved items, linking to the item in its list.
  - The no-WebGL list fallback.
- **`src/lib/globe/world.ts`:** the adapter. It takes `AchievementData` (the same owner-scoped records that My Passport and the badges use) and returns, per category: the highlighted countries (exactly My Passport's list), and per country the completed and saved-only items, with duplicates merged and counts of missing and unclear values.
  - CP22B can pass the real `useAchievements` data straight in.
  - In CP22A it only ever receives `src/demo/globePreview/syntheticWorld.ts`.

## Measured (Linux, headless Chrome, **software WebGL**: SwiftShader, no GPU)

| | |
|---|---|
| Open My Passport → first globe frame (lazy chunk + 2.2 MB of assets, local) | 1.4–1.6 s |
| Renderer init / first frame after assets | 130–160 ms / 500–550 ms |
| JavaScript per frame (camera, uniforms, draw submission) | 0.3 ms |
| Frame time while dragging (software rasteriser, 390 px wide, DPR 2 → 1.5 adaptive) | ~130–150 ms (7–8 fps) |
| Idle frames | 0 |
| GPU texture memory (with mipmaps) | ~72 MB (4096 normal/AO 45 MB, ID 16 MB, land 11 MB, elevation 3 MB) |
| Geometry | 0.9 MB, 25k triangles, 3 draw calls |
| JS heap after the full test run | 13–19 MB |
| Demo bundle: `GlobeCanvas` chunk (Three.js + renderer) | 551 KB min / 140 KB gzip |
| Demo bundle: `MyWorldPreview` chunk (section + preview) | 71 KB / 24 KB gzip |
| Production bundle change | +13 bytes JS (the stub), no assets |

Frame rate on a real GPU, and on the iPhone in particular, is **not measured**: this environment has none, and the software rasteriser's frame rate says nothing about a phone's GPU. The CPU side (0.3 ms per frame) and the draw count (3) leave the frame budget to the GPU. Physical iPhone testing is pending; see the status doc.

## CP22B — production integration

- **Where it lives.** My World is on the real My Passport page for signed-in users, after the headline totals. It replaces the old "Around the world" list: its three category counts, the missing/unclear hints and the per-country lists all live in My World now. The headline "Countries visited" total stays.
- **Data.**
  - `useMyWorld()` (hooks/useAchievements.ts) is the same owner-scoped `['achievements', userId]` query as My Passport and Achievements, through a different `select`. So there's one request, and the three always agree.
  - Edits reach the globe through the existing AchievementWatcher invalidation. The renderer isn't rebuilt and the camera doesn't move.
  - `world.ts` judges "saved for later" within its own category, as Passport counts completions. Copies are counted across all of a category's lists. Links point to the contributing record: `/my-lists/:id?item=` or `/my-list?item=`.
- **States.** Loading uses the page's CP20 skeleton, plus a skeleton while the My World chunk loads. A failed first read shows the existing error with Try again (never zeros). A failed background refresh keeps the confirmed countries, with StaleNotice. Unavailable item details show "–" and a note.
- **Quality tiers.** Terrain detail is chosen in **Globe appearance** and saved on the device. The default is Standard on touch-first devices and in the iPhone app, and High on computers.
  - Switching swaps only the terrain textures (`GlobeRenderer.setTerrain`), then disposes the previous ones. Decoded images are released after every upload.
  - A failed High start retries once at Standard. After a fallback, the globe stays at Standard until the person picks High again.
- **Lifecycle.**
  - **Activity.** The renderer follows TanStack Query's focus manager, the app's single activity signal. On iPhone that signal is fed by Capacitor's `appStateChange`. The globe also pauses for page visibility and when off-screen.
  - **Interrupted gestures** (inactive, hidden, window blur) are dropped. A flight in progress lands where it was going.
  - **Lost context.** It is rebuilt on a fresh context at Standard, at most twice per visit; then the accessible country list takes over.
  - **Leaving.** Navigating away disposes everything. Ten leave-and-return cycles leave one canvas and no growth in the garbage-collected heap.
- **Privacy.**
  - My World is keyed by account. The query is per user id, AccountBoundary cancels and clears on account change, and the remembered camera belongs to one account only (`globeSession.ts`). A late response from the previous account never appears.
  - The highlight colour and terrain detail are device appearance preferences.
  - No public or guest surface renders My World.
- **Production vs demo.**
  - Production builds include the real globe as lazy chunks, plus both tiers' files (only one is fetched).
  - The `?globe` preview's synthetic data sets, live-edit buttons and failure simulations exist only in the demo build. There `@/lib/globe/previewHooks` is swapped for `src/demo/globePreview/achievementOverride.ts`, and the panel resolves to a stub elsewhere.
  - The preview now feeds synthetic records into the real achievements query, so the totals, globe and badges agree there too.
- **iPhone:** see `IPHONE_ACCEPTANCE.md`. The globe isn't approved for release until every item there passes.

### CP22B measurements (headless Chrome, software WebGL: not iPhone figures)

| | Standard | High |
|---|---|---|
| Open My Passport → first globe frame (local assets) | 1.1–1.4 s | 1.3 s |
| Renderer init after assets | 210–290 ms | 230–245 ms |
| GPU textures (estimate, with mipmaps) | 38 MB | 72 MB |
| CPU picking lookup | 16 MB | 16 MB |
| Decoded images held after upload | 0 | 0 |
| Switch Standard → High (load + swap) | — | 155–165 ms |
| JS per frame | 0.2–0.3 ms | 0.2–0.3 ms |
| Heap after GC, before → after 10 leave-and-return cycles | 27.5 → 28.9 MB | |

**Bundle impact vs CP22A:**
- main chunk +4.5 KB (+2.0 KB gzip);
- lazy `MyWorld` 59 KB (18.7 KB gzip);
- lazy `GlobeCanvas` 553 KB (140.7 KB gzip);
- assets in the app bundle +2.63 MB, of which 0.85 MB (Standard) or 2.2 MB (High) is fetched.
