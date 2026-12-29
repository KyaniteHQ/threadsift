export interface Fault {
  readonly rule: string;
  readonly what: string;
}

export const CONTROLS =
  "a[href], button, select, summary, textarea, input, [role='button'], [role='tab'], [role='switch'], [role='radio']";

export const FIELDS =
  "select, textarea, input:not([type='checkbox'], [type='radio'], [type='range'], [type='color'], [type='file'], [type='submit'], [type='button'])";

export const PSEUDO_BOXES = [undefined, "::before", "::after"] as const;

const UNSEEN = ".vh, .skip, [inert]";
const LABEL_LENGTH = 32;

export const app = (): Element => document.querySelector(".app") ?? document.body;

export const isDrawn = (element: Element) =>
  element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
  element.closest(UNSEEN) === null;

export const drawn = (): Array<Element> =>
  [...app().querySelectorAll("*")].filter((element) => isDrawn(element));

export const drawnControls = (wanted: string): Array<HTMLElement> =>
  [...app().querySelectorAll<HTMLElement>(wanted)].filter((element) => isDrawn(element));

export const isChoice = (element: Element): element is HTMLInputElement =>
  element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type);

export const isTextField = (field: Element): field is HTMLInputElement | HTMLTextAreaElement =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;

export const takesDigits = (field: HTMLInputElement | HTMLTextAreaElement) =>
  field.type === "number" || ["decimal", "numeric"].includes(field.inputMode);

export function setValue(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

export const holderOf = (element: Element): Element =>
  isChoice(element) ? (element.closest("label") ?? element.labels?.[0] ?? element) : element;

export const isOff = (element: Element) =>
  element.closest(":disabled, [aria-disabled='true']") !== null;

export const px = (text: string): number => Number(text.replace("px", "")) || 0;

export function parentsOf(from: Element | null): Array<Element> {
  const parents: Array<Element> = [];

  for (let element = from; element !== null && element !== app(); element = element.parentElement) {
    parents.push(element);
  }

  return parents;
}

export const hasText = (element: Element) =>
  [...element.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
  );

const KEPT_SECRET = "code, textarea, input";

function labelOf(element: Element): string {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return element.labels?.[0]?.textContent ?? "";
  }

  return element.closest("pre") === null && element.querySelector(KEPT_SECRET) === null
    ? element.textContent
    : "";
}

export const wordsOf = (element: Element) =>
  (element.getAttribute("aria-label") ?? labelOf(element))
    .trim()
    .replaceAll(/\s+/gu, " ")
    .slice(0, LABEL_LENGTH);

const classesOf = (element: Element) =>
  `${element.tagName.toLowerCase()}${[...element.classList]
    .slice(0, 3)
    .map((name) => `.${name}`)
    .join("")}`;

export function nameOf(element: Element): string {
  const words = wordsOf(element);

  return words === "" ? classesOf(element) : `${classesOf(element)} "${words}"`;
}

export function placeOf(element: Element): string {
  const parent = element.parentElement;

  return parent === null || parent === app()
    ? nameOf(element)
    : `${classesOf(parent)} > ${nameOf(element)}`;
}

export const CLIPS = new Set(["clip", "hidden"]);

export const SCROLLS = new Set(["auto", "scroll"]);

export const scrolls = (element: Element) => SCROLLS.has(getComputedStyle(element).overflowY);

export const scrollerOf = (element: Element | null): Element | null =>
  element === null || scrolls(element) ? element : scrollerOf(element.parentElement);

const LAYER = "dialog, [popover], [role='dialog'], [role='menu']";

export const layerOf = (element: Element) => element.closest(LAYER);
