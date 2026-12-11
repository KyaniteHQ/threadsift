import { Agentation } from "agentation";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { uploadAgainOnNewRun } from "./ui-notes-storage.ts";

function topmostModal(): HTMLElement {
  return [...document.querySelectorAll<HTMLElement>("dialog:modal")].at(-1) ?? document.body;
}

function useTopmostModal(): HTMLElement {
  const [container, setContainer] = useState(topmostModal);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setContainer(topmostModal());
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  return container;
}

function UiNotes({ endpoint }: Readonly<{ endpoint: string }>) {
  const portalContainer = useTopmostModal();

  return (
    <Agentation
      endpoint={endpoint}
      appName="Threadsift"
      copyToClipboard={false}
      portalContainer={portalContainer}
    />
  );
}

export interface UiNotesConfig {
  readonly endpoint: string;
  readonly run: string;
  readonly closed: ReadonlyArray<string>;
}

export function mountUiNotes({ endpoint, run, closed }: Readonly<UiNotesConfig>): void {
  uploadAgainOnNewRun(run, closed);

  const host = document.createElement("div");

  document.body.append(host);
  createRoot(host).render(
    <StrictMode>
      <UiNotes endpoint={new URL(endpoint, location.origin).href} />
    </StrictMode>,
  );
}
