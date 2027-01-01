const ROUNDING = 1;
const SCROLLER = ".sxw > .sx";

function sideways(scroller: HTMLElement) {
  const { scrollLeft, clientWidth, scrollWidth } = scroller;

  return {
    scroller,
    wide: scrollWidth > clientWidth + ROUNDING,
    clippedEnd: scrollLeft + clientWidth < scrollWidth - ROUNDING,
  };
}

function showClippedEnd({ scroller, clippedEnd }: Readonly<ReturnType<typeof sideways>>): void {
  const box = scroller.parentElement;
  if (box !== null) attribute(box, "data-clipped-end", clippedEnd ? "" : null);
}

function showWide({ scroller, wide }: Readonly<ReturnType<typeof sideways>>): void {
  const box = scroller.parentElement;
  if (box !== null) attribute(box, "data-wide", wide ? "" : null);
}

function attribute(element: HTMLElement, name: string, value: string | null): void {
  if (element.getAttribute(name) === value) return;

  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

export function refreshFades(root: HTMLElement): void {
  const boxes = Array.from(root.querySelectorAll<HTMLElement>(SCROLLER), sideways);

  for (const box of boxes) {
    const { scroller, wide } = box;
    showClippedEnd(box);
    showWide(box);
    attribute(scroller, "tabindex", wide ? "0" : null);
    attribute(scroller, "role", wide ? "region" : null);
    attribute(scroller, "aria-label", wide ? (scroller.dataset["label"] ?? "") : null);
  }
}

function scroll({ target }: Readonly<Event>): void {
  if (target instanceof HTMLElement && target.matches(SCROLLER)) showClippedEnd(sideways(target));
}

export function watchFades(root: HTMLElement): () => void {
  const refresh = (): void => {
    refreshFades(root);
  };

  const observer = new ResizeObserver(refresh);
  observer.observe(root);
  refresh();
  root.addEventListener("scroll", scroll, { capture: true, passive: true });
  document.fonts.addEventListener("loadingdone", refresh);

  return () => {
    root.removeEventListener("scroll", scroll, { capture: true });
    document.fonts.removeEventListener("loadingdone", refresh);
    observer.disconnect();
  };
}
