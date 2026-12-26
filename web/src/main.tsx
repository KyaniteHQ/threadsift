import "./app/zod-jitless.ts";
import "@fontsource-variable/besley/wght.css";
import "@fontsource-variable/besley/wght-italic.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { loadFaces } from "../../design/system/font-faces.ts";
import { App } from "./app/App.tsx";
import { preloadLinked, preloadPage } from "./app/lazy-pages.tsx";
import { askOpeningReads } from "./app/opening-reads.ts";
import { PartsProvider } from "./app/PartsProvider.tsx";
import { pathOf } from "./base/address.ts";
import { enterRoute } from "./base/routing.ts";
import { storedSettings } from "./look/use-settings.ts";

const container = document.querySelector("#root");

if (container === null) {
  throw new Error("index.html has no #root element");
}

const settings = storedSettings();
const entered = enterRoute();

void loadFaces(settings.style);
preloadPage(pathOf(entered.address));
askOpeningReads(entered.address, settings.sort);
container.addEventListener("pointerover", preloadLinked);
container.addEventListener("focusin", preloadLinked);

createRoot(container).render(
  <StrictMode>
    <PartsProvider>
      <App entered={entered} settings={settings} />
    </PartsProvider>
  </StrictMode>,
);
