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

const FIELD_FLOOR = 16;
const LONG_OPTION = "W".repeat(80);
const BARE_COUNT = /^\s*\(?\d{1,4}\)?\+?\s*$/u;
const COUNT = /^\s*(?:\(?\d{1,4}\)?\+?|(?:\d{1,4}\s+[\p{L}\p{M}]+[,.]?\s*)+)\s*$/u;
const DIGITS = /\d{1,4}/gu;
const UNGROWN = "sup, time, article";
const PRESSED = "button, a.btn, [role='button'], summary";
const MOST_SPILL = 2;

export interface TextSizes {
  readonly attribute: string;
  readonly options: ReadonlyArray<string>;
}

const measured = new WeakMap<Element, Set<string>>();

function isNew(rule: string, element: Element): boolean {
  const look = document.querySelector<HTMLElement>("[data-style]")?.dataset["style"] ?? "";
  const { fontSize } = getComputedStyle(element);
  const state = [
    rule,
    look,
    element.textContent,
    element.clientWidth,
    element.clientHeight,
    fontSize,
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

function acrossOf(element: Element): string {
  const { height, width, x } = element.getBoundingClientRect();

  return [x, width, height].map((side) => side.toFixed(0)).join(" ");
}

function places(
  grows: (element: Element) => boolean = () => false,
  seenAs: (element: Element) => string = boxOf,
): Places {
  const found = new Map<string, number>();

  for (const element of drawnControls(CONTROLS).filter((each) => !grows(each))) {
    const at = `${placeOf(element)} at ${seenAs(element)}`;

    found.set(at, (found.get(at) ?? 0) + 1);
  }

  return found;
}

const goneFrom = (before: Places, after: Places) =>
  [...before].flatMap(([at, count]) => ((after.get(at) ?? 0) < count ? [at] : []));

const holdsName = (select: Element, names: ReadonlyArray<string>) =>
  [...select.querySelectorAll("option")].some(({ textContent }) =>
    names.some((name) => ` ${textContent} `.includes(` ${name} `)),
  );

export function grownData(names: ReadonlyArray<string>): Array<Fault> {
  const walker = document.createTreeWalker(
    document.querySelector(".app") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const counts: Array<readonly [Node, string]> = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent ?? "";

    if (COUNT.test(text) && node.parentElement?.closest(UNGROWN) === null) {
      counts.push([node, text]);
    }
  }

  const holdsCount = (element: Element) => counts.some(([node]) => element.contains(node));
  const holders = drawnControls(CONTROLS).filter((control) =>
    counts.some(([node, text]) => BARE_COUNT.test(text) && control.contains(node)),
  );
  const boxes = () => holders.map((holder) => boxOf(holder));
  const show = (value: string) => {
    for (const [node, text] of counts) node.textContent = text.replaceAll(DIGITS, () => value);
  };

  show("1");

  const few = places(holdsCount, acrossOf);
  const single = boxes();

  show("88");

  const double = boxes();

  show("888");

  const many = places(holdsCount, acrossOf);

  for (const [node, text] of counts) node.textContent = text;

  const counted = goneFrom(few, many)
    .map((at) => `${at} moves when the counts grow from 1 to 888`)
    .concat(
      holders.flatMap((holder, index) =>
        single[index] === double[index]
          ? []
          : [`${placeOf(holder)} changes size or place when its count grows from 1 to 88`],
      ),
    );
  const fed = drawnControls("select").filter((select) => holdsName(select, names));
  const chosen = fed.flatMap((select) => {
    const others = () => places((element) => element === select);
    const cornerOf = () => {
      const { x, y } = select.getBoundingClientRect();

      return `${x.toFixed(0)} ${y.toFixed(0)}`;
    };
    const name = placeOf(select);
    const before = others();
    const corner = cornerOf();
    const option = new Option(LONG_OPTION);

    select.append(option);

    const after = others();
    const own = cornerOf() === corner ? [] : [`${name} moves when it gets an option of 80 letters`];

    option.remove();

    return goneFrom(before, after)
      .map((at) => `${at} moves when ${name} gets an option of 80 letters`)
      .concat(own);
  });

  return [...counted, ...chosen].map((what) => ({ rule: "grown-data", what }));
}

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

const isInLine = (element: Element) => LAID_IN_LINE.has(getComputedStyle(element).display);

const boxHolding = (element: Element): Element =>
  isInLine(element) && element.parentElement !== null ? boxHolding(element.parentElement) : element;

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

function partsOf(element: Element, hasBoxes: boolean): Array<DOMRect> {
  const fontSize = px(getComputedStyle(element).fontSize);
  const parts = Array.from(element.childNodes).flatMap((node): Array<DOMRect> => {
    if (node instanceof Element) {
      const { position } = getComputedStyle(node);

      if (!isDrawn(node) || position === "absolute" || position === "fixed") return [];
      if (hasBoxes) return [node.getBoundingClientRect()].concat(partsOf(node, hasBoxes));

      return isInLine(node) ? partsOf(node, hasBoxes) : [];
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
  const parts = partsOf(element, element.matches(PRESSED)).map((part) =>
    clips.reduce((left, { shown, across, down }) => within(left, shown, across, down), part),
  );

  return Math.round(
    Math.max(
      0,
      ...parts.flatMap((part) => (part.width === 0 || part.height === 0 ? [] : sides(part))),
    ),
  );
}

export function bigTextSpills(): Array<Fault> {
  const root = document.documentElement;
  const was = root.style.fontSize;
  const written = drawn()
    .filter((element) => hasText(element))
    .map((element) => boxHolding(element));
  const holders = [...new Set(written.concat(drawnControls(PRESSED)))].filter((element) =>
    isNew("big-text-spill", element),
  );

  if (holders.length === 0) return [];

  root.style.fontSize = "200%";

  const found = holders.flatMap((element) => {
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

  root.style.fontSize = was;

  return found;
}
