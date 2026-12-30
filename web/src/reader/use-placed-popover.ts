import { useLayoutEffect, useRef } from "react";

import { placePopover, placementOf } from "./place-popover.ts";

type Source = () => Range | Element;

function refuseRepeat(event: KeyboardEvent): void {
  const pressed = event.key === "Enter" || event.key === " ";

  if (event.repeat && pressed && event.target instanceof HTMLButtonElement) event.preventDefault();
}

function placedWhileShown(element: HTMLElement, source: Source): () => void {
  if (!element.matches(":popover-open")) element.showPopover();

  const placement = placementOf(element);

  const place = (): void => {
    placePopover(element, source(), placement);
  };

  let frame = 0;

  const again = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  };

  const resized = new ResizeObserver(again);
  const listeners = new AbortController();
  const { signal } = listeners;

  place();
  resized.observe(element);
  element.addEventListener("keydown", refuseRepeat, { signal });
  window.addEventListener("resize", again, { signal });
  window.addEventListener(
    "scroll",
    (event) => {
      if (!(event.target instanceof Node && element.contains(event.target))) again();
    },
    { capture: true, signal },
  );

  return () => {
    resized.disconnect();
    cancelAnimationFrame(frame);
    listeners.abort();
  };
}

export function usePlacedPopover(source: Source) {
  const popover = useRef<HTMLDivElement>(null);

  useLayoutEffect(
    () => (popover.current === null ? undefined : placedWhileShown(popover.current, source)),
    [source],
  );

  return popover;
}
