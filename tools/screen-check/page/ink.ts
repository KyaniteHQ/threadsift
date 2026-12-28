import { colorOf, contrast, groundAt, over } from "./color.ts";
import { app, drawn, hasText, isOff, parentsOf, placeOf, px } from "./elements.ts";
import type { Fault } from "./elements.ts";

const TEXT_FLOOR = 4.5;
const LARGE_FLOOR = 3;
const LARGE = 24;
const LARGE_BOLD = 18.66;
const BOLD = 700;

const opacityOf = (element: Element) =>
  parentsOf(element).reduce((all, each) => all * Number(getComputedStyle(each).opacity), 1);

const paintOf = (element: Element) => colorOf(getComputedStyle(element).backgroundColor);

export function canvasFaults(): Array<Fault> {
  const { height, width } = app().getBoundingClientRect();
  const own = paintOf(app());
  const behind = [document.documentElement, document.body]
    .map((element) => paintOf(element))
    .find(([, , , alpha]) => alpha > 0);

  return width < window.innerWidth ||
    height < window.innerHeight ||
    own[3] < 1 ||
    own.join() === (behind ?? [255, 255, 255, 1]).join()
    ? []
    : [
        {
          rule: "canvas",
          what: `${placeOf(app())} is painted ${own.join(" ")} and the page behind it ${behind?.join(" ") ?? "nothing"}, which shows when the reader pulls past its end`,
        },
      ];
}

export function inkFaults(): Array<Fault> {
  const range = document.createRange();

  return drawn().flatMap((element) => {
    if (!hasText(element) || isOff(element) || element.closest("[aria-hidden='true']") !== null) {
      return [];
    }

    range.selectNodeContents(element);

    const line = [...range.getClientRects()].find(({ height, width }) => width > 1 && height > 1);
    const ground =
      line && groundAt(element, line.left + line.width / 2, line.top + line.height / 2);

    if (ground === undefined || ground === null) return [];

    const { color, fontSize, fontWeight } = getComputedStyle(element);
    const [red, green, blue, alpha] = colorOf(color);
    const ink = over([red, green, blue, alpha * opacityOf(element)], ground);
    const size = px(fontSize);
    const isLarge = size >= LARGE || (size >= LARGE_BOLD && Number(fontWeight) >= BOLD);
    const ratio = contrast(ink, ground);

    return ratio < (isLarge ? LARGE_FLOOR : TEXT_FLOOR) - 0.01
      ? [{ rule: "contrast", what: `${placeOf(element)} is ${ratio.toFixed(2)}:1` }]
      : [];
  });
}
