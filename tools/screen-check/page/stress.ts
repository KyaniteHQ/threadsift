import {
  app,
  CONTROLS,
  drawn,
  drawnControls,
  FIELDS,
  hasText,
  isDrawn,
  parentsOf,
  placeOf,
  px,
} from "./elements.ts";
import type { Fault } from "./elements.ts";
import { still } from "./look.ts";

const FIELD_FLOOR = 16;
const PRESSED = "button, a.btn, [role='button'], summary";
const MOST_SPILL = 2;
const WHOLE_PAGE = 0.98;

export interface TextSizes {
  readonly attribute: string;
  readonly options: ReadonlyArray<string>;
}

const measured = new WeakMap<Element, Set<string>>();

function isNew(rule: string, element: Element, place = ""): boolean {
  const look = document.querySelector<HTMLElement>("[data-style]")?.dataset["style"] ?? "";
  const { fontSize } = getComputedStyle(element);
  const state = [
    rule,
    look,
    element.textContent,
    element.clientWidth,
    element.clientHeight,
    fontSize,
    place,
  ].join("|");
  const seen = measured.get(element) ?? new Set<string>();

  if (seen.has(state)) return false;

  measured.set(element, seen.add(state));

  return true;
}

let smallestSize: string | null = null;

function sizeAt(holder: Element, attribute: string, option: string, field: Element): number {
  holder.setAttribute(attribute, option);

  return px(getComputedStyle(field).fontSize);
}

export function smallFields({ attribute, options }: TextSizes): Array<Fault> {
  const holder = document.querySelector(`[${attribute}]`);
  const fields = drawnControls(FIELDS).filter((field) => isNew("small-field", field));
  const [first] = fields;

  if (first === undefined) return [];

  if (holder === null) {
    const what = `no element carries ${attribute}, so the smallest Text size cannot be set`;

    return [{ rule: "small-field", what }];
  }

  const was = holder.getAttribute(attribute) ?? "";

  smallestSize ??=
    options
      .map((option) => [option, sizeAt(holder, attribute, option, first)] as const)
      .toSorted(([, one], [, other]) => one - other)[0]?.[0] ?? was;
  holder.setAttribute(attribute, smallestSize);

  const found = fields.flatMap((field) => {
    const size = px(getComputedStyle(field).fontSize);

    return size < FIELD_FLOOR
      ? [
          {
            rule: "small-field",
            what: `${placeOf(field)} has text of ${String(Number(size.toFixed(2)))}px at the smallest Text size, and a phone zooms into a field under ${String(FIELD_FLOOR)}px`,
          },
        ]
      : [];
  });

  holder.setAttribute(attribute, was);

  return found;
}

type Places = ReadonlyMap<string, number>;

function boxOf(element: Element): string {
  const { height, width, x, y } = element.getBoundingClientRect();

  return [x, y, width, height].map((side) => side.toFixed(0)).join(" ");
}

function places(): Places {
  const found = new Map<string, number>();

  for (const element of drawnControls(CONTROLS)) {
    const at = `${placeOf(element)} at ${boxOf(element)}`;

    found.set(at, (found.get(at) ?? 0) + 1);
  }

  return found;
}

const goneFrom = (before: Places, after: Places) =>
  [...before].flatMap(([at, count]) => ((after.get(at) ?? 0) < count ? [at] : []));

let remembered: Places = new Map();

export function narrowForOneTask(width: number): void {
  const shell = app();

  if (!(shell instanceof HTMLElement)) return;
  const was = shell.style.width;

  remembered = places();
  shell.style.width = `${String(width)}px`;
  document.fonts.dispatchEvent(new Event("loadingdone"));
  window.dispatchEvent(new Event("resize"));
  shell.style.width = was;
}

export function forgottenPlaces(): Array<Fault> {
  return goneFrom(remembered, places()).map((at) => ({
    rule: "narrow-memory",
    what: `${at} does not come back after the window was narrow for a moment`,
  }));
}

const SCROLLED = new Set(["auto", "scroll"]);
const HIDDEN = new Set(["hidden", "clip"]);
const WORDS = /\S+/gu;
const LAID_IN_LINE = new Set(["inline", "contents"]);
const LINES_UP_ITEMS = /flex|grid/u;

const isInLine = (element: Element) => LAID_IN_LINE.has(getComputedStyle(element).display);

const holdsItems = (element: Element) => LINES_UP_ITEMS.test(getComputedStyle(element).display);

const boxHolding = (element: Element): Element =>
  isInLine(element) && element.parentElement !== null ? boxHolding(element.parentElement) : element;

function boxesHolding(element: Element): Array<Element> {
  const box = boxHolding(element);
  const row = box.parentElement;

  return row !== null && holdsItems(row) ? [box, row] : [box];
}

function cutAxes(element: Element): { readonly across: boolean; readonly down: boolean } {
  const { overflowX, overflowY, textOverflow, webkitLineClamp } = getComputedStyle(element);

  if (!element.matches(PRESSED)) {
    return { across: overflowX !== "visible", down: overflowY !== "visible" };
  }

  return {
    across: SCROLLED.has(overflowX) || (overflowX !== "visible" && textOverflow === "ellipsis"),
    down: SCROLLED.has(overflowY) || (overflowY !== "visible" && webkitLineClamp !== "none"),
  };
}

function within(part: DOMRect, box: DOMRect, across: boolean, down: boolean): DOMRect {
  const left = across ? Math.max(part.left, box.left) : part.left;
  const right = across ? Math.min(part.right, box.right) : part.right;
  const top = down ? Math.max(part.top, box.top) : part.top;
  const bottom = down ? Math.min(part.bottom, box.bottom) : part.bottom;

  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

function inked({ height, width, x, y }: DOMRect, fontSize: number): DOMRect {
  const spare = Math.max(0, height - fontSize) / 2;

  return new DOMRect(x, y + spare, width, height - spare * 2);
}

function textRects(node: Node, holder: Element): Array<DOMRect> {
  const text = node.textContent ?? "";
  const isPreserved = getComputedStyle(holder)
    .getPropertyValue("white-space-collapse")
    .startsWith("preserve");
  const spans = isPreserved
    ? Array.from(text.matchAll(WORDS), ({ 0: word, index }) => [index, index + word.length])
    : [[0, text.trim() === "" ? 0 : text.length]];
  const range = document.createRange();

  return spans.flatMap(([from = 0, to = 0]) => {
    range.setStart(node, from);
    range.setEnd(node, to);

    return from === to ? [] : Array.from(range.getClientRects());
  });
}

function heightOf(item: Element, row: Element): DOMRect {
  const { height, top } = item.getBoundingClientRect();

  return new DOMRect(row.getBoundingClientRect().left, top, 1, height);
}

function partsOf(element: Element, hasBoxes: boolean, hasItems: boolean): Array<DOMRect> {
  const fontSize = px(getComputedStyle(element).fontSize);
  const parts = Array.from(element.childNodes).flatMap((node): Array<DOMRect> => {
    if (node instanceof Element) {
      const { position } = getComputedStyle(node);

      if (!isDrawn(node) || position === "absolute" || position === "fixed") return [];
      if (hasBoxes) return [node.getBoundingClientRect()].concat(partsOf(node, hasBoxes, false));

      if (isInLine(node)) return partsOf(node, hasBoxes, hasItems);

      return hasItems && node.textContent.trim() !== "" ? [heightOf(node, element)] : [];
    }

    return textRects(node, element).map((rect) => inked(rect, fontSize));
  });

  const { across, down } = cutAxes(element);
  const box = element.getBoundingClientRect();

  return across || down ? parts.map((part) => within(part, box, across, down)) : parts;
}

function spillOf(element: Element): number {
  const box = element.getBoundingClientRect();
  const trim = getComputedStyle(element).getPropertyValue("text-box-trim");
  const isTrimmed = trim !== "" && trim !== "none";
  const sides = ({ bottom, left, right, top }: DOMRect) =>
    [box.left - left, right - box.right].concat(
      isTrimmed ? [] : [box.top - top, bottom - box.bottom],
    );
  const clips = parentsOf(element.parentElement).flatMap((ancestor) => {
    const { overflowX, overflowY } = getComputedStyle(ancestor);
    const across = HIDDEN.has(overflowX);
    const down = HIDDEN.has(overflowY);

    return across || down ? [{ shown: ancestor.getBoundingClientRect(), across, down }] : [];
  });
  const own = partsOf(element, element.matches(PRESSED), holdsItems(element));
  const parts = own.map((part) =>
    clips.reduce((left, { shown, across, down }) => within(left, shown, across, down), part),
  );

  return Math.round(
    Math.max(
      0,
      ...parts.flatMap((part) => (part.width === 0 || part.height === 0 ? [] : sides(part))),
    ),
  );
}

const pageWidth = () => document.documentElement.clientWidth;

function isScroller(element: Element): boolean {
  const { left, right } = element.getBoundingClientRect();

  return (
    SCROLLED.has(getComputedStyle(element).overflowX) &&
    element.scrollWidth > element.clientWidth &&
    element.clientWidth < pageWidth() * WHOLE_PAGE &&
    left >= -MOST_SPILL &&
    right <= pageWidth() + MOST_SPILL
  );
}

function pastPage(element: Element): number {
  const { left, right, width } = element.getBoundingClientRect();

  return width === 0 || parentsOf(element.parentElement).some((parent) => isScroller(parent))
    ? 0
    : Math.round(Math.max(0, -left, right - pageWidth()));
}

const HELD_VIEWPORT = "width=device-width, initial-scale=1, minimum-scale=1";

async function atBigText<Found>(look: () => Found): Promise<Found> {
  const root = document.documentElement;
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const was = { fontSize: root.style.fontSize, viewport: viewport?.content ?? "" };

  if (viewport !== null) viewport.content = HELD_VIEWPORT;
  root.style.fontSize = "200%";

  const found = await still()
    .then(look)
    .finally(() => {
      root.style.fontSize = was.fontSize;
      if (viewport !== null) viewport.content = was.viewport;
    });

  await still();

  return found;
}

function cutFaults(elements: ReadonlyArray<Element>): Array<Fault> {
  const past = new Map(elements.map((element) => [element, pastPage(element)]));
  const isCut = (element: Element) => (past.get(element) ?? 0) > MOST_SPILL;

  return elements.flatMap((element) =>
    isCut(element) && !parentsOf(element.parentElement).some((parent) => isCut(parent))
      ? [
          {
            rule: "big-text-cut",
            what: `${placeOf(element)} reaches ${String(past.get(element) ?? 0)}px past the page at 200 percent text`,
          },
        ]
      : [],
  );
}

function spillFaults(elements: ReadonlyArray<Element>): Array<Fault> {
  return elements.flatMap((element) => {
    const over = spillOf(element);

    return over > MOST_SPILL
      ? [
          {
            rule: "big-text-spill",
            what: `${placeOf(element)} has text that leaves it by ${String(over)}px at 200 percent text`,
          },
        ]
      : [];
  });
}

function textHolders(): Array<Element> {
  const written = drawn()
    .filter((element) => hasText(element))
    .flatMap((element) => boxesHolding(element));

  return [...new Set(written.concat(drawnControls(PRESSED)))];
}

const textAndControls = () => [...new Set(textHolders().concat(drawnControls(CONTROLS)))];

const placeAcross = (element: Element) =>
  [element.getBoundingClientRect().x.toFixed(0), pageWidth()].join(" ");

export function bigTextSpills(): Promise<Array<Fault>> {
  const holding = textHolders().filter((element) => isNew("big-text-spill", element));
  const before = textAndControls();
  const changed = before.filter((element) => isNew("big-text-cut", element, placeAcross(element)));
  const pastAlready = new Set(before.filter((element) => pastPage(element) > 0));

  return holding.length === 0 && changed.length === 0
    ? Promise.resolve([])
    : atBigText(() => [
        ...spillFaults(holding),
        ...cutFaults(textAndControls().filter((element) => !pastAlready.has(element))),
      ]);
}
