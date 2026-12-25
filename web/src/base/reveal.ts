import { pixelsOf } from "./css-length.ts";

export function scrolls(overflow: string): boolean {
  return overflow === "auto" || overflow === "scroll";
}

function scrollingPane(element: HTMLElement): HTMLElement | null {
  for (let parent: HTMLElement | null = element; parent !== null; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);

    if (scrolls(overflowY) && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
  }

  return null;
}

export function revealWithin(pane: HTMLElement, element: HTMLElement): void {
  const paneBox = pane.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(pane);
  const top = paneBox.top + (pixelsOf(scrollPaddingTop) ?? 0);
  const bottom = paneBox.bottom - (pixelsOf(scrollPaddingBottom) ?? 0);

  if (box.top < top) {
    pane.scrollTop -= Math.ceil(top - box.top);
  } else if (box.bottom > bottom) {
    pane.scrollTop += Math.ceil(box.bottom - bottom);
  }
}

export function revealInPane(element: HTMLElement): void {
  const pane = scrollingPane(element);

  if (pane !== null) revealWithin(pane, element);
}

export function readerTitleOf(element: Element): HTMLElement | null {
  return element.closest(".reader")?.querySelector<HTMLElement>(".rd-title") ?? null;
}

export function scrollToTop(element: HTMLElement): void {
  const pane = scrollingPane(element);

  if (pane !== null) {
    pane.scrollTop = 0;
  }
}

export function focusListStart(pane: HTMLElement): void {
  const start = pane.querySelector<HTMLElement>(".it-open, .noresults button");

  (start ?? pane).focus();
}
