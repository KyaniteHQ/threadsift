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

interface Cards {
  readonly links: string;
  readonly row: string;
  readonly link: string;
}

const LIBRARY_CARDS: Cards = { links: ".list .it-open", row: "article.it", link: ".it-open" };

export function focusNeighbour(
  scope: Element | null,
  direction: 1 | -1,
  { links, row, link }: Readonly<Cards>,
): boolean {
  const all = [...(scope?.querySelectorAll<HTMLElement>(links) ?? [])];
  const focused = document.activeElement?.closest(row)?.querySelector<HTMLElement>(link) ?? null;
  const at = focused === null ? -1 : all.indexOf(focused);
  const next = at < 0 ? (direction > 0 ? all.at(0) : all.at(-1)) : all[at + direction];

  next?.focus();

  return next !== undefined;
}

export function focusNeighbourCard(scope: Element | null, direction: 1 | -1): boolean {
  return focusNeighbour(scope, direction, LIBRARY_CARDS);
}
