import { app, CONTROLS, drawnControls, FIELDS, isDrawn, placeOf, px } from "./elements.ts";
import type { Fault } from "./elements.ts";

const PHONE = '[data-bp~="phone"]';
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

const measured = new Set<string>();

function isNew(rule: string, element: Element): boolean {
  const look = document.querySelector<HTMLElement>("[data-style]")?.dataset["style"] ?? "";
  const key = [rule, look, placeOf(element), element.textContent, element.clientWidth].join("|");

  if (measured.has(key)) return false;

  measured.add(key);

  return true;
}

let smallestSize: string | null = null;

function sizeAt(holder: Element, attribute: string, option: string, field: Element): number {
  holder.setAttribute(attribute, option);

  return px(getComputedStyle(field).fontSize);
}

export function smallFields({ attribute, options }: TextSizes): Array<Fault> {
  const holder = document.querySelector(`[${attribute}]`);
  const fields =
    holder?.matches(PHONE) === true
      ? drawnControls(FIELDS).filter((field) => isNew("small-field", field))
      : [];
  const [first] = fields;

  if (holder === null || first === undefined) return [];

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

function places(grows: (element: Element) => boolean = () => false): Places {
  const found = new Map<string, number>();

  for (const element of drawnControls(CONTROLS).filter((each) => !grows(each))) {
    const at = `${placeOf(element)} at ${boxOf(element)}`;

    found.set(at, (found.get(at) ?? 0) + 1);
  }

  return found;
}

const goneFrom = (before: Places, after: Places) =>
  [...before].flatMap(([at, count]) => ((after.get(at) ?? 0) < count ? [at] : []));

export function grownData(): Array<Fault> {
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

  const few = places(holdsCount);
  const single = boxes();

  show("88");

  const double = boxes();

  show("888");

  const many = places(holdsCount);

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
  const chosen = drawnControls("select").flatMap((select) => {
    const others = () => places((element) => element === select);
    const before = others();
    const option = new Option(LONG_OPTION);

    select.append(option);

    const after = others();

    option.remove();

    return goneFrom(before, after).map(
      (at) => `${at} moves when ${placeOf(select)} gets an option of 80 letters`,
    );
  });

  return [...counted, ...chosen].map((what) => ({ rule: "grown-data", what }));
}

let remembered: Places = new Map();

export function narrowForOneTask(share: number): void {
  const shell = app();

  if (!(shell instanceof HTMLElement)) return;
  const was = shell.style.width;

  remembered = places();
  shell.style.width = `${String(share)}px`;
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

function truncates(element: Element): boolean {
  const { overflowX, overflowY, textOverflow, webkitLineClamp } = getComputedStyle(element);

  return (
    [overflowX, overflowY].some((overflow) => overflow !== "visible") &&
    (textOverflow === "ellipsis" || webkitLineClamp !== "none")
  );
}

function within(part: DOMRect, box: DOMRect): DOMRect {
  const left = Math.max(part.left, box.left);
  const top = Math.max(part.top, box.top);

  return new DOMRect(
    left,
    top,
    Math.max(0, Math.min(part.right, box.right) - left),
    Math.max(0, Math.min(part.bottom, box.bottom) - top),
  );
}

function inked({ height, width, x, y }: DOMRect, fontSize: number): DOMRect {
  const spare = Math.max(0, height - fontSize) / 2;

  return new DOMRect(x, y + spare, width, height - spare * 2);
}

function partsOf(element: Element): Array<DOMRect> {
  const fontSize = px(getComputedStyle(element).fontSize);
  const parts = Array.from(element.childNodes).flatMap((node): Array<DOMRect> => {
    if (node instanceof Element) {
      const { position } = getComputedStyle(node);

      return !isDrawn(node) || position === "absolute" || position === "fixed"
        ? []
        : [node.getBoundingClientRect()].concat(partsOf(node));
    }

    const range = document.createRange();

    range.selectNodeContents(node);

    return node.textContent?.trim() === ""
      ? []
      : Array.from(range.getClientRects(), (rect) => inked(rect, fontSize));
  });

  if (!truncates(element)) return parts;

  const box = element.getBoundingClientRect();

  return parts.map((part) => within(part, box));
}

function spillOf(element: Element): number {
  const box = element.getBoundingClientRect();

  return Math.round(
    Math.max(
      0,
      ...partsOf(element).flatMap(({ bottom, height, left, right, top, width }) =>
        width === 0 || height === 0
          ? []
          : [box.left - left, right - box.right, box.top - top, bottom - box.bottom],
      ),
    ),
  );
}

export function bigTextSpills(): Array<Fault> {
  const root = document.documentElement;
  const was = root.style.fontSize;
  const buttons = drawnControls(PRESSED).filter((element) => isNew("big-text-spill", element));

  if (buttons.length === 0) return [];

  root.style.fontSize = "200%";

  const found = buttons.flatMap((element) => {
    const over = spillOf(element);

    return over > MOST_SPILL
      ? [
          {
            rule: "big-text-spill",
            what: `${placeOf(element)} has a label that leaves it by ${String(over)}px at 200 percent text`,
          },
        ]
      : [];
  });

  root.style.fontSize = was;

  return found;
}
