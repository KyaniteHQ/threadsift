import { useEffect } from "react";

import { sectionOf, settleSectionAddress } from "./routing.ts";

const PAGE_TITLE = ".pg-title";

function reveal(id: string): void {
  const target = id === "" ? null : document.querySelector(`#${CSS.escape(id)}`);

  if (target === null) return;

  target.scrollIntoView({ block: "start" });

  const active = document.activeElement;

  if (active === null || active === document.body || active.matches(PAGE_TITLE)) {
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
