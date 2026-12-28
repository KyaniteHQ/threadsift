import { CONTROLS, drawnControls, isOff, parentsOf, placeOf } from "./elements.ts";
import type { Fault } from "./elements.ts";

const PSEUDO_BOXES = [undefined, "::before", "::after"];
const RING = [
  "background-color",
  "border-bottom-color",
  "border-bottom-width",
  "border-top-color",
  "border-top-width",
  "box-shadow",
  "outline-color",
  "outline-style",
  "outline-width",
  "text-decoration-line",
];

const ringOf = (element: Element) =>
  PSEUDO_BOXES.map((pseudo) => {
    const style = getComputedStyle(element, pseudo);

    return RING.map((name) =>
      style.outlineStyle === "none" && name.startsWith("outline")
        ? ""
        : style.getPropertyValue(name),
    ).join(";");
  }).join("|");

const isMasked = (element: Element) =>
  parentsOf(element).some((parent) => getComputedStyle(parent).maskImage !== "none");

const labelsOf = (element: HTMLElement): ReadonlyArray<Element> =>
  element instanceof HTMLInputElement ? [...(element.labels ?? [])] : [];

function ringFault(element: HTMLElement): Array<Fault> {
  const next = element.nextElementSibling;
  const watched = [
    ...new Set([
      ...parentsOf(element),
      ...labelsOf(element).flatMap((label) => parentsOf(label)),
      ...(next === null ? [] : [next]),
    ]),
  ];
  const before = watched.map((each) => ringOf(each));

  element.focus({ preventScroll: true });

  if (document.activeElement !== element) return [];

  const changed = watched.filter((each, index) => ringOf(each) !== before[index]);
  const isFaded = changed.every((each) => isMasked(each));

  element.blur();

  if (changed.length === 0) {
    return [{ rule: "no-focus-ring", what: `${placeOf(element)} looks the same with the focus` }];
  }

  return isFaded
    ? [
        {
          rule: "masked-focus-ring",
          what: `${placeOf(element)} has a focus ring that a mask fades away`,
        },
      ]
    : [];
}

export function ringFaults(): Array<Fault> {
  const active = document.activeElement;

  if (active instanceof HTMLElement) active.blur();

  return drawnControls(`${CONTROLS}, [tabindex='0']`)
    .filter((element) => !isOff(element))
    .flatMap((element) => ringFault(element));
}
