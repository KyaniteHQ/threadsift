import { useEffect } from "react";

import { elementById } from "./element-by-id.ts";
import { sectionOf, settleSectionAddress } from "./routing.ts";

const PASSIVE_FOCUS = ".pg-title, .st-rail *";

function reveal(id: string): void {
  const target = id === "" ? null : elementById(id);

  if (target === null) return;

  target.scrollIntoView({ block: "start" });

  const active = document.activeElement;

  if (active === null || active === document.body || active.matches(PASSIVE_FOCUS)) {
    target.querySelector("h2")?.focus({ preventScroll: true });
  }
}

export function revealSectionAfterRender(id: string): void {
  window.requestAnimationFrame(() => {
    reveal(id);
  });
}

export function useHashTarget(ready: boolean): void {
  useEffect(() => {
    if (!ready) return;

    reveal(sectionOf(window.location.href));
    settleSectionAddress();
  }, [ready]);
}
