import { Agentation } from "agentation";
import { StrictMode, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";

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

function subscribeToRoute(notify: () => void): () => void {
  navigation.addEventListener("currententrychange", notify);

  return () => {
    navigation.removeEventListener("currententrychange", notify);
  };
}

function committedRoute(): string {
  return location.pathname + location.hash;
}

function UiNotes({ endpoint }: Readonly<{ endpoint: string }>) {
  const portalContainer = useTopmostModal();
  const route = useSyncExternalStore(subscribeToRoute, committedRoute);

  return (
    <Agentation
      key={route}
      useHashLocation
      endpoint={endpoint}
      appName="Threadsift"
      copyToClipboard={false}
      portalContainer={portalContainer}
    />
  );
}

export function mountUiNotes(endpoint: string): void {
  const host = document.createElement("div");

  document.body.append(host);
  createRoot(host).render(
    <StrictMode>
      <UiNotes endpoint={new URL(endpoint, location.origin).href} />
    </StrictMode>,
  );
}
