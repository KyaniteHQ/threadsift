import "./zod-jitless.ts";
import "@fontsource/commit-mono/400.css";
import "@fontsource/commit-mono/500.css";
import "@fontsource/commit-mono/600.css";
import "@fontsource/commit-mono/700.css";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css";
import "@fontsource-variable/atkinson-hyperlegible-mono/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-mono/wght-italic.css";
import "../../design/system/tokens.css";
import "../../design/system/components.css";
import "./page.css";
import "./access.css";
import "./highlights-page.css";
import "./row-list.css";
import "./topic-page.css";
import "./import-page.css";
import "./bot-setup-page.css";
import "./index-page.css";
import "./log-page.css";
import "./proposals-page.css";
import "./quote-text.css";
import "./related.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { prepareFont } from "../../design/system/font-faces.ts";
import { App } from "./App.tsx";
import { preloadEntry, preloadLinked } from "./lazy-pages.tsx";
import { currentPath } from "./routing.ts";
import { storedSettings } from "./use-settings.ts";

const container = document.querySelector("#root");

if (container === null) {
  throw new Error("web/index.html has no #root element");
}

const settings = storedSettings();

void prepareFont(settings.font);
preloadEntry(currentPath(), settings, container.clientWidth);
container.addEventListener("pointerover", preloadLinked);
container.addEventListener("focusin", preloadLinked);

createRoot(container).render(
  <StrictMode>
    <App settings={settings} />
  </StrictMode>,
);

const uiNotesPath = import.meta.env.VITE_UI_NOTES_ENDPOINT;

const uiNotesRun = import.meta.env.VITE_UI_NOTES_RUN;

const uiNotesClosed = import.meta.env.VITE_UI_NOTES_CLOSED;

if (
  import.meta.env.DEV &&
  uiNotesPath !== undefined &&
  uiNotesRun !== undefined &&
  uiNotesClosed !== undefined
) {
  const { mountUiNotes } = await import("./ui-notes.tsx");

  mountUiNotes(uiNotesPath, uiNotesRun, uiNotesClosed);
}
