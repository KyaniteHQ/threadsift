import { announceNavigation } from "./reading-place.ts";

export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export function scrollInto(element: HTMLElement, block: ScrollLogicalPosition): void {
  announceNavigation(element);
  element.scrollIntoView({
    block,
    behavior: matchMedia(REDUCED_MOTION).matches ? "auto" : "smooth",
  });
}

export function scrollAndFocus(element: HTMLElement, block: ScrollLogicalPosition): void {
  element.focus({ preventScroll: true });
  scrollInto(element, block);
}

let handingOver = false;

export function handOverFocus(to: HTMLElement): void {
  handingOver = true;

  try {
    to.focus({ preventScroll: true });
  } finally {
    handingOver = false;
  }
}

const pending = new WeakMap<Element, () => void>();

function headingIn(reader: Element): HTMLElement | null {
  return reader.querySelector<HTMLElement>(".rd-comments h3");
}

function isLoading(reader: Element): boolean {
  return reader.querySelector(".rd-loading") !== null;
}

function jumpWhenRendered(reader: Element): void {
  pending.get(reader)?.();

  const observer = new MutationObserver(() => {
    const heading = headingIn(reader);

    if (heading === null && isLoading(reader)) return;

    cancel();

    if (heading !== null) scrollAndFocus(heading, "start");
  });

  function cancel(): void {
    observer.disconnect();
    document.removeEventListener("focusin", ownerMovedFocus, true);
    pending.delete(reader);
  }

  function ownerMovedFocus(): void {
    if (!handingOver) cancel();
  }

  pending.set(reader, cancel);
  document.addEventListener("focusin", ownerMovedFocus, true);
  observer.observe(reader, { childList: true, subtree: true });
}

export function jumpToComments(from: HTMLElement): void {
  const reader = from.closest(".reader");

  if (reader === null) return;

  const heading = headingIn(reader);

  if (heading !== null) scrollAndFocus(heading, "start");
  else if (isLoading(reader)) jumpWhenRendered(reader);
}
