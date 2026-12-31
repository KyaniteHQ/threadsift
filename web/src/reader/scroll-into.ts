const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const CLEAR_PX = 16;

export const READER = "[data-reader]";

const behavior = () => (matchMedia(REDUCED_MOTION).matches ? "auto" : "smooth");

export function scrollAndFocus(element: HTMLElement): void {
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "center", behavior: behavior() });
}

export function scrollClearOf(bar: Element, words: Range | Element): void {
  const { top, bottom } = bar.getBoundingClientRect();
  const covered = words.getBoundingClientRect().bottom + CLEAR_PX - top;

  if (bottom < innerHeight || covered <= 0) return;

  document.querySelector(READER)?.scrollBy({ top: covered, behavior: behavior() });
}
