import type { PanelRefs } from "./panel-dom.ts";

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

export function watchOutsidePress(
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
}

export function refuseCancel(dialog: HTMLElement, signal: AbortSignal): void {
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
    },
    { signal },
  );
}

export function watchDismissal(
  dialog: HTMLElement,
  dismiss: () => void,
  signal: AbortSignal,
  outside?: (press: Press) => boolean,
): void {
  watchOutsidePress(dialog, dismiss, signal, outside);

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
