import { useEffect, useEffectEvent } from "react";

import { sectionOf } from "./address.ts";
import { useRoute } from "./navigate-context.ts";

const PASSIVE_FOCUS = ".pg-title, .st-rail *";

function reveal(id: string): void {
  const target = id === "" ? null : document.getElementById(id);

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
  const { address } = useRoute();

  const arrive = useEffectEvent(() => {
    reveal(sectionOf(address));
  });

  useEffect(() => {
    if (ready) arrive();
  }, [ready]);
}
