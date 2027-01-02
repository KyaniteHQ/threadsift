const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function scrollBehavior(): ScrollBehavior {
  return matchMedia(REDUCED_MOTION).matches ? "auto" : "smooth";
}

export function scrollInto(element: HTMLElement, block: ScrollLogicalPosition): void {
  element.scrollIntoView({ block, behavior: scrollBehavior() });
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

const PARTS = { comments: ".rd-comments .rd-h", mine: ".rd-mine .rd-h" } as const;

export type ReaderPart = keyof typeof PARTS;

function headingIn(reader: Element, part: ReaderPart): HTMLElement | null {
  return reader.querySelector<HTMLElement>(PARTS[part]);
}

function isLoading(reader: Element): boolean {
  return reader.querySelector(".rd-loading") !== null;
}

function isStarted(reader: Element): boolean {
  return reader.querySelector(".rd-orig[aria-busy]") !== null;
}

function jumpWhenRendered(reader: Element, part: ReaderPart): void {
  pending.get(reader)?.();

  const observer = new MutationObserver(() => {
    const heading = headingIn(reader, part);

    if (isStarted(reader) || (heading === null && isLoading(reader))) return;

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

function slotOf(element: Element): Element | null {
  return element.closest(".reader-slot");
}

export interface LeftPlace {
  readonly top: number;
  readonly inText: boolean;
}

function placeBefore(reader: Element, heading: HTMLElement): LeftPlace | null {
  const slot = slotOf(reader);

  if (slot === null) return null;

  const { bottom } = slot.getBoundingClientRect();
  const isBelow = (element: HTMLElement) => element.getBoundingClientRect().top >= bottom;
  const comments = headingIn(reader, "comments");

  return isBelow(heading)
    ? { top: slot.scrollTop, inText: comments === null || isBelow(comments) }
    : null;
}

export function jumpToPart(from: HTMLElement, part: ReaderPart): LeftPlace | null {
  const reader = from.closest(".reader");

  if (reader === null) return null;

  const heading = headingIn(reader, part);

  if (heading === null) {
    if (isLoading(reader)) jumpWhenRendered(reader, part);

    return null;
  }

  const left = placeBefore(reader, heading);

  scrollAndFocus(heading, "start");

  return left;
}

export function isPast(from: HTMLElement, place: number): boolean {
  return (slotOf(from)?.scrollTop ?? 0) > place;
}

export function returnTo(from: HTMLElement, place: number): void {
  from.focus({ preventScroll: true });
  slotOf(from)?.scrollTo({ top: place, behavior: scrollBehavior() });
}
