import { colorOf, contrast, groundAt, isLight, over } from "./color.ts";
import {
  CONTROLS,
  drawnControls,
  FIELDS,
  isOff,
  layerOf,
  nameOf,
  parentsOf,
  placeOf,
  px,
  scrollerOf,
} from "./elements.ts";
import type { Fault } from "./elements.ts";

const FIELD_TEXT = 16;
const LINK_LETTERS = 16;
const LETTER_WIDTH = 0.5;
const WINDOW_SHARE = 0.25;
const VISIBLE_FILL = 1.02;
const VISIBLE_EDGE = 1.2;
const PINNED = new Set(["fixed", "sticky"]);
const TARGETS = `${CONTROLS}, mark, [role='link']`;

function smallText(element: HTMLElement): Array<Fault> {
  const { fontSize } = getComputedStyle(element);

  return px(fontSize) < FIELD_TEXT
    ? [
        {
          rule: "field-text",
          what: `${placeOf(element)} has text of ${fontSize}, and a phone zooms the page into a field under 16px`,
        },
      ]
    : [];
}

function cutValue(element: HTMLElement): Array<Fault> {
  const isGiven =
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    element.readOnly;

  return isGiven &&
    (element.scrollHeight > element.clientHeight + 1 ||
      element.scrollWidth > element.clientWidth + 1)
    ? [{ rule: "value-cut", what: `${placeOf(element)} hides a part of the value it shows` }]
    : [];
}

function narrowLinkField(element: HTMLElement): Array<Fault> {
  const { fontSize, paddingLeft, paddingRight } = getComputedStyle(element);
  const room = element.clientWidth - px(paddingLeft) - px(paddingRight);
  const letter = px(fontSize) * LETTER_WIDTH;
  const letters = Math.floor(room / letter);
  const wanted = Math.min(LINK_LETTERS, (window.innerWidth * WINDOW_SHARE) / letter);

  return element.matches("[type='url'], [inputmode='url']") && letters < wanted
    ? [
        {
          rule: "narrow-field",
          what: `${placeOf(element)} shows about ${String(letters)} letters of a link`,
        },
      ]
    : [];
}

function wrongScheme(element: HTMLElement): Array<Fault> {
  const schemes = getComputedStyle(element).colorScheme.split(" ");
  const { left, top } = element.getBoundingClientRect();
  const ground = element.parentElement && groundAt(element.parentElement, left - 1, top - 1);

  if (ground === null || (schemes.includes("light") && schemes.includes("dark"))) return [];

  const isDark = schemes.includes("dark");

  return isLight(ground) === isDark
    ? [
        {
          rule: "scheme-mismatch",
          what: `${placeOf(element)} draws in the ${isDark ? "dark" : "light"} colour scheme on a ${isDark ? "light" : "dark"} ground`,
        },
      ]
    : [];
}

function lostButton(element: HTMLElement): Array<Fault> {
  const style = getComputedStyle(element);
  const fill = colorOf(style.backgroundColor);
  const { left, top, width } = element.getBoundingClientRect();
  const ground =
    element.parentElement && groundAt(element.parentElement, left + width / 2, top - 1);

  if (isOff(element) || ground === null || fill[3] < 1 || style.backgroundImage !== "none") {
    return [];
  }

  const hasEdge =
    style.borderTopStyle !== "none" &&
    px(style.borderTopWidth) > 0 &&
    contrast(over(colorOf(style.borderTopColor), ground), ground) >= VISIBLE_EDGE;

  return contrast(fill, ground) < VISIBLE_FILL &&
    !hasEdge &&
    style.boxShadow === "none" &&
    style.textDecorationLine === "none"
    ? [{ rule: "lost-button", what: `${placeOf(element)} has the fill of the ground behind it` }]
    : [];
}

const isPinnedOver = (cover: Element, element: Element) =>
  parentsOf(cover).some(
    (parent) => PINNED.has(getComputedStyle(parent).position) && !parent.contains(element),
  );

function isCover(element: HTMLElement, hit: Element | null): hit is Element {
  const cover = hit?.closest(TARGETS) ?? null;

  if (cover === null || cover.contains(element) || element.contains(cover)) return false;

  const isLabelled =
    cover instanceof HTMLInputElement &&
    [...(cover.labels ?? [])].some((label) => label.contains(element));

  return (
    !isLabelled &&
    scrollerOf(cover.parentElement) === scrollerOf(element.parentElement) &&
    layerOf(cover) === layerOf(element) &&
    !isPinnedOver(cover, element)
  );
}

function covered(element: HTMLElement): Array<Fault> {
  const [box] = element.getClientRects();

  if (
    box === undefined ||
    box.top < 0 ||
    box.left < 0 ||
    box.bottom > window.innerHeight ||
    box.right > window.innerWidth
  ) {
    return [];
  }

  const { paddingLeft, paddingRight } = getComputedStyle(element);
  const start = box.left + px(paddingLeft);
  const width = box.width - px(paddingLeft) - px(paddingRight);
  const cover = [0.1, 0.5, 0.9]
    .map((part) => document.elementFromPoint(start + width * part, box.top + box.height / 2))
    .find((hit) => isCover(element, hit));

  return cover === undefined || cover === null
    ? []
    : [{ rule: "covered", what: `${placeOf(element)} lies under ${nameOf(cover)}` }];
}

export function controlFaults(phone: boolean): Array<Fault> {
  const fields = drawnControls(FIELDS);

  return [
    ...(phone ? fields.flatMap((element) => smallText(element)) : []),
    ...fields.flatMap((element) => cutValue(element)),
    ...fields.flatMap((element) => narrowLinkField(element)),
    ...fields.flatMap((element) => wrongScheme(element)),
    ...drawnControls("button, a.btn, [role='button']").flatMap((element) => lostButton(element)),
    ...drawnControls(TARGETS).flatMap((element) => covered(element)),
  ];
}
