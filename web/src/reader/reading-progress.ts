import { clamp } from "../base/clamp.ts";

function scrollRange(slot: HTMLElement): number {
  return slot.scrollHeight - slot.clientHeight;
}

export function fitsOnScreen(slot: HTMLElement): boolean {
  return slot.clientHeight > 0 && scrollRange(slot) <= 0;
}

const END_TOLERANCE_PX = 1;

export function atEnd(slot: HTMLElement): boolean {
  const range = scrollRange(slot);

  return range > 0 && range - slot.scrollTop <= END_TOLERANCE_PX;
}

export function scrolledFraction(slot: HTMLElement): number {
  const range = scrollRange(slot);

  return range > 0 ? clamp(slot.scrollTop / range, 0, 1) : 0;
}

export function followProgress(slot: HTMLElement, bar: HTMLElement): (() => void) | undefined {
  if (CSS.supports("animation-timeline: scroll()")) return undefined;

  let frame = 0;

  const set = (): void => {
    frame = 0;
    bar.style.setProperty("--progress", scrolledFraction(slot).toFixed(4));
  };

  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(set);
  };

  set();
  slot.addEventListener("scroll", schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(slot);

  if (slot.firstElementChild !== null) observer.observe(slot.firstElementChild);

  return () => {
    cancelAnimationFrame(frame);
    slot.removeEventListener("scroll", schedule);
    observer.disconnect();
  };
}
