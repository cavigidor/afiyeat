# CP22A — My World topographic globe (preview)

**Launch on the Mac:**

```bash
git fetch origin && git checkout cp22/globe-preview && npm ci && npm run design:preview -- --globe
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
