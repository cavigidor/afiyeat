import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";
import { BUILD_COMMIT, BUILD_TIME } from "@/lib/buildInfo";

// First thing in the console on every launch, so attaching Safari Web
// Inspector to the device answers "which build is this?" immediately -
// including when the answer is "not the one you just installed".
console.info(`[Afiyeat] build ${BUILD_COMMIT} (${BUILD_TIME})`);

import "./index.css";
import { startAppearance } from "@/lib/appearance";
import { installClosingSurfaceGuard } from "@/lib/motion/closingSurfaces";

const render = () =>
  createRoot(document.getElementById("root")!).render(
    <HelmetProvider>
      <App />
    </HelmetProvider>
  );

// CP23B: sheets, dialogs and menus that are animating away can't be reached.
installClosingSurfaceGuard();
// CP16: light/dark from the system appearance, and iOS text size, before the first render.
startAppearance();
render();
