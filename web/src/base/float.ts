import type { RefObject } from "react";

import { pixelsOf } from "./css-length.ts";
import { topmostModal } from "./topmost-modal.ts";

export const PORTAL_ROOT: Readonly<RefObject<HTMLElement | null>> = {
  get current() {
    return topmostModal() ?? document.querySelector<HTMLElement>(".app");
  },
};

export function floatGap(): number {
  const style = getComputedStyle(PORTAL_ROOT.current ?? document.documentElement);

  return pixelsOf(style.getPropertyValue("--s2").trim()) ?? 0;
}

export function refusedPress(
  narrow: boolean,
  { reason, cancel }: Readonly<{ reason: string; cancel: () => void }>,
): boolean {
  const refused = narrow && reason === "outside-press";

  if (refused) cancel();

  return refused;
}

export const BACKDROP_CLASS = "fixed inset-0 z-(--z-popover)";

export const FLOAT_CLASS =
  "border-(length:--float-edge) border-line-2 bg-surface font-ui text-text shadow-float";

export const LIST_CLASS = `${FLOAT_CLASS} relative max-h-(--available-height) max-w-[calc(100vw-var(--s4))] overflow-y-auto [scrollbar-gutter:auto] overscroll-contain rounded-r3 py-s1 text-meta leading-label outline-hidden`;

export const ROW_CLASS =
  "flex min-h-target cursor-pointer items-center outline-offset-[-2px] data-highlighted:bg-surface-2 active:bg-press";
