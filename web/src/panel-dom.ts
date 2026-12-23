import type { RefObject } from "react";

import { awaitRoom, keepInWindow, sizeRow } from "./panel-place.ts";
import type { Squeeze } from "./panel-place.ts";
import { revealWithin } from "./reveal.ts";

export type PanelRefs = Readonly<{
  opener: RefObject<HTMLButtonElement | null>;
  panel: RefObject<HTMLDialogElement | null>;
}>;

export const PANEL_CLASS = "st-pop";

export const TOAST = { "data-toast": "" } as const;

export const PANEL_SELECTOR = `:is(dialog.${PANEL_CLASS}, [role="menu"], [role="listbox"], [role="dialog"]:not([data-toast]))`;

export function panelHoldsFocus(): boolean {
  return document.activeElement?.closest(PANEL_SELECTOR) instanceof Element;
}

const FIRST_CHOICE = '.st-body input[type="radio"]:checked';

const FIRST_CONTROL = ".st-body :is(a[href], button)";

const KEYED = "[data-focus-key]";

const BODY = ".st-body";

export interface Carry {
  readonly focusKey: string | null;
  readonly scrollTop: number;
}

export interface CarryStore {
  readonly read: () => Carry;
  readonly write: (carry: Carry) => void;
}

const SUBPIXEL = 0.5;

function focusedIn(dialog: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;

  if (!(focused instanceof HTMLElement) || !dialog.contains(focused)) return null;

  return focused.closest("label") ?? focused;
}

function isClipped(control: HTMLElement, pane: HTMLElement): boolean {
  const room = pane.getBoundingClientRect();
  const box = control.getBoundingClientRect();

  return box.top < room.top - SUBPIXEL || box.bottom > room.bottom + SUBPIXEL;
}

function panesOf(control: HTMLElement, dialog: HTMLElement, body: HTMLElement): Array<HTMLElement> {
  return body.contains(control) ? [body, dialog] : [dialog];
}

function isFocusShown(dialog: HTMLElement, body: HTMLElement): boolean {
  const control = focusedIn(dialog);

  return (
    control === null || !panesOf(control, dialog, body).some((pane) => isClipped(control, pane))
  );
}

function revealFocus(dialog: HTMLElement, body: HTMLElement): void {
  const control = focusedIn(dialog);

  if (control === null) return;

  for (const pane of panesOf(control, dialog, body)) {
    if (isClipped(control, pane)) revealWithin(pane, control);
  }
}

function sizeOf({
  clientWidth,
  clientHeight,
}: Readonly<Pick<HTMLElement, "clientWidth" | "clientHeight">>): string {
  return `${String(clientWidth)} ${String(clientHeight)}`;
}

function keepFocusShown(dialog: HTMLElement, body: HTMLElement, signal: AbortSignal): void {
  const sizes = (): string => `${sizeOf(dialog)} ${sizeOf(body)}`;
  let shown = true;
  let size = sizes();

  const note = (): void => {
    if (sizes() === size) shown = isFocusShown(dialog, body);
  };

  const resizes = new ResizeObserver(() => {
    size = sizes();

    if (shown) revealFocus(dialog, body);

    note();
  });

  dialog.addEventListener("scroll", note, { capture: true, signal });
  dialog.addEventListener("focusin", note, { signal });

  signal.addEventListener("abort", () => {
    resizes.disconnect();
  });

  resizes.observe(dialog);
  resizes.observe(body);
}

function keyOf(element: Element | null): string | null {
  return element?.closest<HTMLElement>(KEYED)?.dataset["focusKey"] ?? null;
}

function restoreInto(dialog: HTMLElement, { focusKey, scrollTop }: Readonly<Carry>): void {
  const body = dialog.querySelector<HTMLElement>(BODY);

  if (body !== null) body.scrollTop = scrollTop;

  const keyed = [...dialog.querySelectorAll<HTMLElement>(KEYED)].find(
    (each) => each.dataset["focusKey"] === focusKey,
  );

  (
    keyed ??
    dialog.querySelector<HTMLElement>(FIRST_CHOICE) ??
    dialog.querySelector<HTMLElement>(FIRST_CONTROL)
  )?.focus({ preventScroll: true });

  if (body !== null) revealFocus(dialog, body);
}

function followFocus(dialog: HTMLElement, carry: CarryStore, signal: AbortSignal): void {
  let holder: Element | null = null;

  const note = (): void => {
    holder = document.activeElement;
    carry.write({ ...carry.read(), focusKey: keyOf(holder) });
  };

  const removals = new MutationObserver(() => {
    const dropped = holder?.isConnected === false && document.activeElement === document.body;

    if (dropped && dialog.hasAttribute("open")) restoreInto(dialog, carry.read());
  });

  if (dialog.contains(document.activeElement)) note();

  dialog.addEventListener("focusin", note, { signal });

  dialog.addEventListener(
    "focusout",
    ({ target }) => {
      queueMicrotask(() => {
        if (target === holder && holder?.isConnected === true) holder = null;
      });
    },
    { signal },
  );

  removals.observe(dialog, { childList: true, subtree: true });
  signal.addEventListener("abort", () => {
    removals.disconnect();
  });
}

function followInto(dialog: HTMLElement, carry: CarryStore, signal: AbortSignal): void {
  followFocus(dialog, carry, signal);

  const body = dialog.querySelector<HTMLElement>(BODY);

  if (body === null) return;

  body.addEventListener(
    "scroll",
    () => {
      carry.write({ ...carry.read(), scrollTop: body.scrollTop });
    },
    { signal },
  );

  keepFocusShown(dialog, body, signal);
}

export type PanelForm = Readonly<{
  modal: boolean;
  spot: Squeeze | null;
  masthead: RefObject<HTMLElement | null> | undefined;
  squeeze: (spot: Squeeze | null) => void;
}>;

function holdEnd(
  dialog: HTMLElement,
  opener: HTMLElement | null,
  masthead: HTMLElement | null,
  signal: AbortSignal,
): void {
  if (opener === null || masthead === null) return;

  const end = masthead.getBoundingClientRect().right - opener.getBoundingClientRect().right;

  dialog.style.setProperty("--pop-end", `${String(end)}px`);
  signal.addEventListener("abort", () => {
    dialog.style.removeProperty("--pop-end");
  });
}

export function showPanel(
  { opener, panel }: PanelRefs,
  { modal, spot, masthead, squeeze }: PanelForm,
  carry: CarryStore,
  signal: AbortSignal,
): void {
  const dialog = panel.current;

  if (dialog === null) return;

  let placed = true;

  if (modal) {
    dialog.showModal();
    sizeRow(dialog);

    if (spot !== null) {
      awaitRoom(
        spot,
        () => {
          squeeze(null);
        },
        signal,
      );
    }
  } else {
    dialog.show();
    holdEnd(dialog, opener.current, masthead?.current ?? null, signal);
    placed = keepInWindow(dialog, squeeze, signal);
  }

  queueMicrotask(() => {
    if (signal.aborted) return;

    if (!placed) keepInWindow(dialog, squeeze, signal);

    restoreInto(dialog, carry.read());
    followInto(dialog, carry, signal);
  });

  signal.addEventListener("abort", () => {
    dialog.close();
  });
}
