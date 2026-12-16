import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { execSync } from "node:child_process";
import { componentTagger } from "lovable-tagger";

// Stamped into the bundle at build time so the running app can say exactly
// which build it is (see src/lib/buildInfo.ts, shown at the bottom of the
// Profile screen and logged to the console on boot).
//
// Without this, "is the device actually running the latest code?" is
// unanswerable from the outside - which is exactly the question that turned
// a one-line config problem into days of debugging: the source, the native
// build and the synced assets were all correct, while the app on the phone
// was quietly running something else entirely. A visible stamp turns that
// from an argument into a one-glance fact.
function gitShortHash(): string {
  try {
    return execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    // Lovable's build container (or a tarball checkout) may have no git -
    // the timestamp alone is still enough to tell two builds apart.
    return "nogit";
  }
}

// CP16: preload the app typeface (Host Grotesk, latin subset - the one every screen needs) from
// index.html, so the browser starts reading it alongside the stylesheet instead of after it. The file is
// local (bundled), so this is fast and offline; nothing waits for it (font-display: swap).
function preloadAppFont(): Plugin {
  let base = "/";
  return {
    name: "afiyeat-preload-app-font",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => /host-grotesk-latin-wght-normal-[\w-]+\.woff2$/.test(f));
        if (!file) return [];
        return [{ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", href: `${base}${file}`, crossorigin: "" }, injectTo: "head-prepend" }];
      },
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    // An externally reachable dev server requires an explicit trusted --host override.
    host: "127.0.0.1",
    port: 8080,
  },
  plugins: [react(), preloadAppFont(), mode === "development" && componentTagger()].filter(Boolean),
  // "demo" (npm run build:demo) is a click-through preview with an in-browser fake backend
  // (src/demo/): the Supabase client is swapped for the demo one and nothing reaches any server.
  // Every other mode resolves exactly as before.
  base: mode === "demo" ? "./" : undefined,
  resolve: {
    alias: [
      ...(mode === "demo"
        ? [
            { find: /^@\/integrations\/supabase\/client$/, replacement: path.resolve(__dirname, "./src/demo/demoClient.ts") },
            // CP22B: the globe preview's synthetic data sets (`?globe`), demo build only.
            { find: /^@\/lib\/globe\/previewHooks$/, replacement: path.resolve(__dirname, "./src/demo/globePreview/achievementOverride.ts") },
          ]
        : [
            // CP22A: the globe is a demo-only preview until CP22B; keep its code and assets out of other builds.
            { find: /^@\/demo\/motionPreview\/MotionPreview$/, replacement: path.resolve(__dirname, "./src/demo/motionPreview/MotionPreview.stub.tsx") },
            { find: /^@\/demo\/globePreview\/MyWorldPreview$/, replacement: path.resolve(__dirname, "./src/demo/globePreview/MyWorldPreview.stub.tsx") },
          ]),
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
  },
  define: {
    __BUILD_COMMIT__: JSON.stringify(gitShortHash()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
}));
