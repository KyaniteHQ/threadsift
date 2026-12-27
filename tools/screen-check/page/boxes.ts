import {
  app,
  drawn,
  hasText,
  FIELDS,
  nameOf,
  placeOf,
  px,
  scrollerOf,
  scrolls,
} from "./elements.ts";
import type { Fault } from "./elements.ts";

const LINE = 12;
const FLOATS = new Set(["absolute", "fixed"]);

function isHeld(element: Element | null): boolean {
  if (element === null || element === document.body) return false;

  const { overflowY, position } = getComputedStyle(element);

  if (overflowY !== "visible") return true;

  return isHeld(
    position === "absolute" && element instanceof HTMLElement
      ? element.offsetParent
      : element.parentElement,
  );
}

function tallPage(): Array<Fault> {
  const bottom = Math.max(window.innerHeight, app().getBoundingClientRect().bottom);
  const { scrollHeight } = document.documentElement;

  if (scrollHeight <= bottom + 1) return [];

  const outside = [...document.body.querySelectorAll("*")].findLast(
    (element) =>
      element.getBoundingClientRect().bottom > bottom + 1 &&
      !isHeld(
        element instanceof HTMLElement && getComputedStyle(element).position === "absolute"
          ? element.offsetParent
          : element.parentElement,
      ),
  );

  return [
    {
      rule: "page-taller",
      what: `the page scrolls behind the app, ${String(scrollHeight)} over ${bottom.toFixed(0)}, because of ${outside === undefined ? "an unknown element" : placeOf(outside)}`,
    },
  ];
}

function escapes(element: Element): Array<Fault> {
  if (
    !(element instanceof HTMLElement) ||
    element.offsetParent === null ||
    getComputedStyle(element).position !== "absolute"
  ) {
    return [];
  }

  const scroller = scrollerOf(element.parentElement);

  return scroller === null || scroller === app() || scroller.contains(element.offsetParent)
    ? []
    : [
        {
          rule: "escapes-scroller",
          what: `${placeOf(element)} is placed outside ${nameOf(scroller).split(" ")[0] ?? ""}, which scrolls, so it stays behind and can make the page taller than the window`,
        },
      ];
}

const isFull = (element: Element | null): boolean => {
  if (element === null || element === app()) return false;

  const tallest = px(getComputedStyle(element).maxHeight);

  return (
    (tallest > 0 && element.getBoundingClientRect().height >= tallest - 1) ||
    isFull(element.parentElement)
  );
};

function sliver(element: Element): Array<Fault> {
  const extra = element.scrollHeight - element.clientHeight;

  return scrolls(element) &&
    element.clientWidth < window.innerWidth / 2 &&
    extra > 0 &&
    extra < LINE &&
    !isFull(element)
    ? [{ rule: "sliver-scroll", what: `${placeOf(element)} scrolls by ${String(extra)}px` }]
    : [];
}

function emptyGaps(element: Element): Array<Fault> {
  const { columnGap, display, flexDirection, gridTemplateColumns, gridTemplateRows, rowGap } =
    getComputedStyle(element);
  const isFlex = display.endsWith("flex");

  if (!isFlex && !(display.endsWith("grid") && !gridTemplateColumns.includes(" "))) return [];

  const isRow = isFlex && flexDirection.startsWith("row");
  const gap = px(isRow ? columnGap : rowGap);
  const children = [...element.children].filter((child) => {
    const { display: own, position } = getComputedStyle(child);

    return own !== "none" && own !== "contents" && !FLOATS.has(position);
  });

  const sharesCells = !isFlex && gridTemplateRows.split(" ").length < children.length;

  if (gap <= 1 || children.length < 2 || sharesCells) return [];

  return children.flatMap((child) => {
    const { width, height } = child.getBoundingClientRect();
    const { marginBottom, marginLeft, marginRight, marginTop } = getComputedStyle(child);
    const margins = isRow ? [marginLeft, marginRight] : [marginTop, marginBottom];
    const taken = margins.reduce((sum, margin) => sum + px(margin), isRow ? width : height);

    return taken < 0.5 && taken + gap > 1 && child.textContent.trim() === ""
      ? [
          {
            rule: "empty-gap",
            what: `${placeOf(child)} is empty and takes a gap of ${String(gap)}px`,
          },
        ]
      : [];
  });
}

function hidingBar(element: Element): Array<Fault> {
  const { position, top } = getComputedStyle(element);
  const scroller = scrollerOf(element.parentElement);

  if (position !== "sticky" || top === "auto" || scroller === null) return [];

  const { height, width } = element.getBoundingClientRect();
  const isBar = width > scroller.clientWidth / 2 && height < scroller.clientHeight / 2;
  const kept = px(getComputedStyle(scroller).scrollPaddingTop);

  return isBar && kept < px(top) + height - 1
    ? [
        {
          rule: "bar-covers-focus",
          what: `${placeOf(element)} covers what gets the focus: ${nameOf(scroller)} needs a scroll-padding-top of ${(px(top) + height).toFixed(0)}px and has ${String(kept)}`,
        },
      ]
    : [];
}

function foreignFont(element: Element, families: ReadonlySet<string>): Array<Fault> {
  if (!hasText(element) && !element.matches(FIELDS)) return [];

  const { fontFamily } = getComputedStyle(element);

  return fontFamily.includes(",") || families.has(fontFamily.replaceAll('"', ""))
    ? []
    : [
        {
          rule: "foreign-font",
          what: `${placeOf(element)} shows ${fontFamily}, the browser's own face`,
        },
      ];
}

export function boxFaults(): Array<Fault> {
  const families = new Set([...document.fonts].map(({ family }) => family.replaceAll('"', "")));

  const elements = drawn();

  return [
    ...tallPage(),
    ...[...app().querySelectorAll("*")].flatMap((element) => escapes(element)),
    ...elements.flatMap((element) => sliver(element)),
    ...elements.flatMap((element) => emptyGaps(element)),
    ...elements.flatMap((element) => hidingBar(element)),
    ...elements.flatMap((element) => foreignFont(element, families)),
  ];
}
