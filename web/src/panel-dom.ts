import type { RefObject } from "react";

import { pixelsOf } from "./css-length.ts";
import { revealInPane } from "./reveal.ts";

export type PanelRefs = Readonly<{
  opener: RefObject<HTMLButtonElement | null>;
  panel: RefObject<HTMLDialogElement | null>;
}>;

export const PANEL_CLASS = "st-pop";

export const PANEL_SELECTOR = `dialog.${PANEL_CLASS}`;

export function panelHoldsFocus(): boolean {
  return document.activeElement?.closest(PANEL_SELECTOR) instanceof Element;
}

const SUBPIXEL = 0.5;

function clippedFocus(body: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;

  if (!(focused instanceof HTMLElement) || !body.contains(focused)) return null;

  const control = focused.closest("label") ?? focused;
  const room = body.getBoundingClientRect();
  const box = control.getBoundingClientRect();
  const clipped = box.top < room.top - SUBPIXEL || box.bottom > room.bottom + SUBPIXEL;

  return clipped ? control : null;
}

function sizeOf({
  clientWidth,
  clientHeight,
}: Readonly<Pick<HTMLElement, "clientWidth" | "clientHeight">>): string {
  return `${String(clientWidth)} ${String(clientHeight)}`;
}

export function keepFocusShown(body: HTMLElement, signal: AbortSignal): void {
  let shown = true;
  let size = sizeOf(body);

  const reveal = (): void => {
    const control = clippedFocus(body);

    if (control !== null) revealInPane(control);
  };

  const note = (): void => {
    if (sizeOf(body) === size) shown = clippedFocus(body) === null;
  };

  const resizes = new ResizeObserver(() => {
    size = sizeOf(body);

    if (shown) reveal();

    note();
  });

  reveal();
  body.addEventListener("scroll", note, { signal });
  body.addEventListener("focusin", note, { signal });

  signal.addEventListener("abort", () => {
    resizes.disconnect();
  });

  resizes.observe(body);
}

const POP_SHIFT = "--pop-shift";

const POP_FIT = "--pop-fit";

export function keepInWindow(panel: HTMLElement, signal: AbortSignal): void {
  const fit = (): void => {
    panel.style.removeProperty(POP_SHIFT);

    const margin = pixelsOf(getComputedStyle(panel).getPropertyValue("--s4").trim()) ?? 0;
    const { left, top } = panel.getBoundingClientRect();
    const bottom = document.documentElement.clientHeight - margin;

    panel.style.setProperty(POP_SHIFT, `${String(Math.max(0, margin - left))}px`);
    panel.style.setProperty(POP_FIT, `${String(bottom - top)}px`);
  };

  const resizes = new ResizeObserver(fit);
  const placedBy = [document.documentElement, panel.offsetParent, panel.closest(".reader-slot")];

  fit();
  window.addEventListener("resize", fit, { signal });

  for (const element of placedBy) {
    if (element !== null) resizes.observe(element);
  }

  signal.addEventListener("abort", () => {
    resizes.disconnect();
    panel.style.removeProperty(POP_SHIFT);
    panel.style.removeProperty(POP_FIT);
  });
}

function isOutside(refs: PanelRefs, target: EventTarget | null): boolean {
  const panel = refs.panel.current;

  return (
    panel !== null &&
    target instanceof Node &&
    !panel.contains(target) &&
    refs.opener.current?.contains(target) !== true
  );
}

function isInside(
  panel: HTMLElement,
  point: Readonly<{ clientX: number; clientY: number }>,
): boolean {
  const box = panel.getBoundingClientRect();

  return (
    point.clientX >= box.left &&
    point.clientX <= box.right &&
    point.clientY >= box.top &&
    point.clientY <= box.bottom
  );
}

type Close = (refocusOpener: boolean) => void;

export function watchPopover(refs: PanelRefs, close: Close, signal: AbortSignal): void {
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (isOutside(refs, event.target)) {
        close(false);
      }
    },
    { capture: true, signal },
  );

  document.addEventListener(
    "focusout",
    (event) => {
      if (isOutside(refs, event.relatedTarget)) {
        close(false);
      }
    },
    { signal },
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    },
    { capture: true, signal },
  );
}

type Press = Readonly<Pick<MouseEvent, "target" | "clientX" | "clientY">>;

export function watchDismissal(
  dialog: HTMLElement,
  dismiss: () => void,
  signal: AbortSignal,
  outside: (press: Press) => boolean = (press) => press.target === dialog,
): void {
  let pressedOutside = false;

  dialog.addEventListener(
    "pointerdown",
    (event) => {
      pressedOutside = outside(event);
    },
    { signal },
  );

  dialog.addEventListener(
    "click",
    (event) => {
      if (pressedOutside && outside(event)) dismiss();

      pressedOutside = false;
    },
    { signal },
  );

  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      dismiss();
    },
    { signal },
  );
}

export function watchSheet(refs: PanelRefs, close: Close, signal: AbortSignal): void {
  const panel = refs.panel.current;

  if (panel !== null) {
    watchDismissal(
      panel,
      () => {
        close(true);
      },
      signal,
      (press) => press.target === panel && !isInside(panel, press),
    );
  }
}
