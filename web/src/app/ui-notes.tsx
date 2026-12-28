import { Agentation } from "agentation";
import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";

import { addressIn, pathOf } from "../base/address.ts";
import { useTopmostModal } from "../base/topmost-modal.ts";

function subscribeToRoute(notify: () => void): () => void {
  navigation.addEventListener("currententrychange", notify);

  return () => {
    navigation.removeEventListener("currententrychange", notify);
  };
}

function committedRoute(): string {
  return pathOf(addressIn(location)) + location.hash;
}

function UiNotes() {
  const portalContainer = useTopmostModal() ?? document.body;
  const route = useSyncExternalStore(subscribeToRoute, committedRoute);

  return (
    <Agentation
      key={route}
      useHashLocation
      appName="Threadsift"
      portalContainer={portalContainer}
    />
  );
}

export function mountUiNotes(): void {
  const host = document.createElement("div");

  document.body.append(host);
  createRoot(host).render(
    <StrictMode>
      <UiNotes />
    </StrictMode>,
  );
}
