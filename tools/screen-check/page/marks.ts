import { colorOf, contrast, groundAt, groundOf, over } from "./color.ts";
import type { Rgba } from "./color.ts";
import {
  CONTROLS,
  drawn,
  drawnControls,
  FIELDS,
  hasText,
  isDrawn,
  isOff,
  placeOf,
  px,
} from "./elements.ts";
import type { Fault } from "./elements.ts";

const MARK_FLOOR = 3;
const DOT = { least: 4, most: 16 } as const;
const FRAME_ROOM = 32;
const COLOUR_CODED = "[data-topic]";
const EMPTY_FIELDS = ":not(select, [readonly])";
const PSEUDO_BOXES = [undefined, "::before", "::after"] as const;
const SIDES = ["top", "right", "bottom", "left"];
const SHAPES = "path, circle, rect, line, polyline, polygon, ellipse, use";

const isBare = (element: Element) =>
  !element.matches("input, select, textarea") &&
  element.querySelector("img, video, canvas") === null &&
  ![element, ...element.querySelectorAll("*")].some((each) => hasText(each) && isDrawn(each));

function boxColors(style: CSSStyleDeclaration): Array<string> {
  const edges = SIDES.flatMap((side) =>
    px(style.getPropertyValue(`border-${side}-width`)) > 0 &&
    style.getPropertyValue(`border-${side}-style`) !== "none"
      ? [style.getPropertyValue(`border-${side}-color`)]
      : [],
  );

  return [...edges, style.backgroundColor];
}

type Box = "::after" | "::before" | undefined;

function colorsOf(element: Element, pseudos: ReadonlyArray<Box> = PSEUDO_BOXES): Array<string> {
  if (element.matches(SHAPES)) {
    const { fill, stroke } = getComputedStyle(element);

    return [fill, stroke].filter((paint) => paint !== "none" && !paint.startsWith("url("));
  }

  return pseudos.flatMap((pseudo) => {
    const style = getComputedStyle(element, pseudo);
    const isDrawnBox = pseudo === undefined || !["none", "normal"].includes(style.content);

    return isDrawnBox ? boxColors(style) : [];
  });
}

const shows = (color: string) => colorOf(color)[3] > 0;

const best = (colors: ReadonlyArray<string>, ground: Rgba) =>
  Math.max(...colors.map((color) => contrast(over(colorOf(color), ground), ground)));

export interface Dot {
  readonly element: Element;
  readonly name: string;
  readonly ratio: () => number;
}

const isDot = (width: number, height: number) =>
  Math.min(width, height) >= DOT.least &&
  Math.max(width, height) <= DOT.most &&
  Math.abs(width - height) <= DOT.least / 2;

const paintsBox = (style: CSSStyleDeclaration) =>
  style.backgroundImage === "none" &&
  style.maskImage === "none" &&
  boxColors(style).some((color) => shows(color));

function dotsOf(element: HTMLElement): Array<Dot> {
  return PSEUDO_BOXES.flatMap((pseudo) => {
    const style = getComputedStyle(element, pseudo);
    const isBox =
      pseudo === undefined
        ? element.childNodes.length === 0 && !element.matches(CONTROLS)
        : style.content === '""' && style.opacity !== "0";

    if (!isBox || !isDot(px(style.width), px(style.height)) || !paintsBox(style)) return [];

    return [
      {
        element,
        name: `${placeOf(element)}${pseudo ?? ""}`,
        ratio: () => {
          const behind = groundOf(element);
          const own = colorOf(getComputedStyle(element).backgroundColor);
          const ground = behind === null || pseudo === undefined ? behind : over(own, behind);

          return ground === null
            ? MARK_FLOOR
            : best(boxColors(getComputedStyle(element, pseudo)), ground);
        },
      },
    ];
  });
}

const allDots = () =>
  drawn().flatMap((element) =>
    element instanceof HTMLElement && !isOff(element) ? dotsOf(element) : [],
  );

export const clearDots = () => allDots().filter(({ ratio }) => ratio() >= MARK_FLOOR);

function framesOf(field: Element): Array<Element> {
  const most = field.getBoundingClientRect().height + FRAME_ROOM;
  const frames: Array<Element> = [];

  for (
    let element: Element | null = field;
    element !== null && element.getBoundingClientRect().height <= most;
    element = element.parentElement
  ) {
    frames.push(element);
  }

  return frames;
}

function fieldEdges(): Array<Fault> {
  return drawnControls(FIELDS).flatMap((field) => {
    if (isOff(field) || !field.matches(EMPTY_FIELDS)) return [];

    const ratio = Math.max(
      ...framesOf(field).map((frame) => {
        const ground = groundOf(frame);

        return ground === null ? MARK_FLOOR : best(colorsOf(frame), ground);
      }),
    );

    return ratio < MARK_FLOOR
      ? [{ rule: "faint-mark", what: `${placeOf(field)} has an edge of ${ratio.toFixed(2)}:1` }]
      : [];
  });
}

const faintDots = () =>
  allDots().flatMap(({ element, name, ratio }) =>
    element.closest(COLOUR_CODED) === null && ratio() < MARK_FLOOR
      ? [{ rule: "faint-mark", what: `the dot ${name} is ${ratio().toFixed(2)}:1` }]
      : [],
  );

export const markFaults = (): Array<Fault> => [...bareControls(), ...fieldEdges(), ...faintDots()];

function bareControls(): Array<Fault> {
  return drawnControls(CONTROLS).flatMap((element) => {
    if (isOff(element) || !isBare(element) || element.parentElement === null) return [];

    const { height, left, top, width } = element.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const behind = groundAt(element.parentElement, x, y);
    const own = groundAt(element, x, y);

    if (behind === null || own === null) return [];

    const inside = [...element.querySelectorAll("*")]
      .flatMap((part) => colorsOf(part))
      .concat(colorsOf(element, ["::before", "::after"]))
      .filter((color) => shows(color));
    const ratio =
      inside.length === 0 ? best(colorsOf(element, [undefined]), behind) : best(inside, own);

    return ratio < MARK_FLOOR
      ? [
          {
            rule: "faint-mark",
            what: `${placeOf(element)} shows no text and its mark is ${ratio.toFixed(2)}:1`,
          },
        ]
      : [];
  });
}
