import { pixelsOf } from "../base/css-length.ts";

export type Squeeze = Readonly<{
  anchor: Element;
  gap: number;
  need: number;
  width: number;
  height: number;
}>;

const POP_SHIFT = "--pop-shift";

const POP_FIT = "--pop-fit";

const POP_LEAST = "--pop-least";

const POP_ROW = "--pop-row";

const CONTROLS = "label, select, button, a";

function lengthOf(value: string): number {
  return pixelsOf(value.trim()) ?? 0;
}

function styled(element: Element, property: string): number {
  return lengthOf(getComputedStyle(element).getPropertyValue(property));
}

function clippersOf(anchor: Element): ReadonlyArray<Element> {
  const clippers: Array<Element> = [];

  for (
    let each = anchor.parentElement;
    each !== null && each !== document.body;
    each = each.parentElement
  ) {
    if (getComputedStyle(each).overflowY !== "visible") clippers.push(each);
  }

  return clippers;
}

function barOf(anchor: Element): Element {
  return anchor.parentElement ?? anchor;
}

function roomBelow(anchor: Element, gap: number): number {
  const floors = clippersOf(anchor).map((each) => each.getBoundingClientRect().bottom);
  const floor = Math.min(document.documentElement.clientHeight, ...floors);

  return floor - styled(anchor, "--s4") - anchor.getBoundingClientRect().bottom - gap;
}

function write(panel: HTMLElement, property: string, pixels: number): void {
  const value = `${String(pixels)}px`;

  if (panel.style.getPropertyValue(property) !== value) panel.style.setProperty(property, value);
}

export function sizeRow(panel: HTMLElement): void {
  const body = panel.querySelector<HTMLElement>(".st-body");

  if (body === null) return;

  const controls = [...body.querySelectorAll<HTMLElement>(CONTROLS)];
  const tallest = Math.max(0, ...controls.map((each) => each.offsetHeight));

  const scrollbar = body.offsetHeight - body.clientHeight;

  write(panel, POP_ROW, tallest + styled(body, "scroll-padding-top") * 2 + scrollbar);
}

function leastOf(panel: HTMLElement): number {
  const body = panel.querySelector(".st-body");
  const row = body === null ? 0 : styled(body, "min-height");
  const fixed = [...panel.querySelectorAll<HTMLElement>(".st-head, .st-foot")];

  return fixed.reduce(
    (sum, each) => sum + each.offsetHeight,
    row + panel.offsetHeight - panel.clientHeight,
  );
}

function onEachChange(anchor: Element, update: () => void, signal: AbortSignal): void {
  let frame = 0;

  const run = (): void => {
    frame = 0;
    update();
  };

  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(run);
  };

  const resizes = new ResizeObserver(schedule);

  window.addEventListener("resize", schedule, { signal });

  for (const element of [document.documentElement, barOf(anchor), ...clippersOf(anchor)]) {
    resizes.observe(element);
  }

  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    resizes.disconnect();
  });
}

export function keepInWindow(
  panel: HTMLElement,
  squeeze: (spot: Squeeze) => void,
  signal: AbortSignal,
): boolean {
  const anchor = panel.offsetParent;

  if (anchor === null) return false;

  const fit = (): void => {
    sizeRow(panel);

    const { left, top } = panel.getBoundingClientRect();
    const gap = top - anchor.getBoundingClientRect().bottom;
    const need = leastOf(panel);
    const room = roomBelow(anchor, gap);

    if (room < need) {
      squeeze({ anchor, gap, need, width: window.innerWidth, height: window.innerHeight });

      return;
    }

    const start = left - lengthOf(panel.style.getPropertyValue(POP_SHIFT));

    write(panel, POP_SHIFT, Math.max(0, styled(anchor, "--s4") - start));
    write(panel, POP_LEAST, need);
    write(panel, POP_FIT, room);
  };

  fit();
  onEachChange(anchor, fit, signal);

  signal.addEventListener("abort", () => {
    for (const property of [POP_SHIFT, POP_LEAST, POP_FIT]) panel.style.removeProperty(property);
  });

  return true;
}

export function awaitRoom(
  { anchor, gap, need, width, height }: Squeeze,
  release: () => void,
  signal: AbortSignal,
): void {
  const check = (): void => {
    const resized = window.innerWidth !== width || window.innerHeight !== height;

    if (!anchor.isConnected || (resized && roomBelow(anchor, gap) >= need)) release();
  };

  onEachChange(anchor, check, signal);
}
