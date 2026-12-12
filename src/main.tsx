import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";
import { BUILD_COMMIT, BUILD_TIME } from "@/lib/buildInfo";

// First thing in the console on every launch, so attaching Safari Web
// Inspector to the device answers "which build is this?" immediately -
// including when the answer is "not the one you just installed".
console.info(`[Afiyeat] build ${BUILD_COMMIT} (${BUILD_TIME})`);

import "./index.css";

const render = () =>
  createRoot(document.getElementById("root")!).render(
    <HelmetProvider>
      <App />
    </HelmetProvider>
  );

// CP16A: the design preview exists only in the demo build. VITE_DEMO is replaced at build time, so in
// every other build this branch - and the preview module with its fonts - is removed entirely.
if (import.meta.env.VITE_DEMO === "1") {
  import("@/design/preview").then((m) => m.startDesignPreview()).catch(() => undefined).finally(render);
} else {
  render();
}
