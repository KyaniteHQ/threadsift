import { colorOf, contrast, groundAt, over } from "./color.ts";
import type { Rgba } from "./color.ts";
import { CONTROLS, drawnControls, hasText, isDrawn, isOff, placeOf, px } from "./elements.ts";
import type { Fault } from "./elements.ts";

const MARK_FLOOR = 3;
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

export function markFaults(): Array<Fault> {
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
