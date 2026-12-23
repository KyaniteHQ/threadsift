import "./zod-jitless.ts";
import "@fontsource-variable/besley/wght.css";
import "@fontsource-variable/besley/wght-italic.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { loadFaces } from "../../design/system/font-faces.ts";
import { App } from "./App.tsx";
import { preloadEntry, preloadLinked } from "./lazy-pages.tsx";
import { PartsProvider } from "./PartsProvider.tsx";
import { currentPath } from "./routing.ts";
import { storedSettings } from "./use-settings.ts";

const container = document.querySelector("#root");

if (container === null) {
  throw new Error("web/index.html has no #root element");
}

const settings = storedSettings();

void loadFaces(settings.style);
preloadEntry(currentPath(), settings, container.clientWidth);
container.addEventListener("pointerover", preloadLinked);
container.addEventListener("focusin", preloadLinked);

createRoot(container).render(
  <StrictMode>
    <PartsProvider>
      <App settings={settings} />
    </PartsProvider>
  </StrictMode>,
);
