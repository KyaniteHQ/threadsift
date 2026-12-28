import {
  app,
  CONTROLS,
  drawn,
  drawnControls,
  FIELDS,
  hasText,
  isChoice,
  holderOf,
  isDrawn,
  isOff,
  placeOf,
  px,
  scrollerOf,
  wordsOf,
} from "./elements.ts";
import type { Fault } from "./elements.ts";

const PRESSABLE =
  "button, summary, select, [role='button'], [role='switch'], [role='tab'], [role='radio'], [role='menuitem'], input[type='checkbox'], input[type='radio']";
const TYPED = `:is(${FIELDS}):not(select, [readonly])`;
const KINDS = { press: PRESSABLE, type: TYPED } as const;

type Kind = keyof typeof KINDS;
const GROUP =
  "[role='toolbar'], [role='group'], [role='radiogroup'], [role='dialog'], form, li, header, section, main";
const PART = "form, dialog, [popover], [role='dialog'], section, main";
const COLOURS_ONLY = "data-theme=";
const ROW = "li, article";
const LAYER_MARK = "data-screen-check-layer";
const FLOATING = new Set(["absolute", "fixed"]);
const FILLED_WITH = "Sample value for a field";
const EDGE = 1;
const FLOAT_EDGE = 2;
const MESSAGE_GAP = 40;

export interface Control {
  readonly kind: Kind;
  readonly key: string;
  readonly name: string;
  readonly submits: boolean;
  readonly chooses: boolean;
}

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly under: string | null;
}

interface Place {
  readonly left: number;
  readonly top: number;
  readonly inside: number;
  readonly width: number;
}

interface Aimed {
  readonly element: HTMLElement;
  readonly scope: Element;
  readonly hasOtherParts: () => boolean;
  readonly controls: ReadonlySet<Element>;
  readonly floats: ReadonlySet<Element>;
  readonly keys: ReadonlySet<string>;
  readonly places: ReadonlyArray<readonly [Element, Place]>;
  readonly own: readonly [Element, Place];
  readonly ownSize: string;
  readonly address: string;
  readonly look: string;
  readonly scrolled: number;
  readonly texts: ReadonlyMap<Element, number>;
}

export type Reach = "form" | "part" | "row";

let aimed: Aimed | null = null;
let changes = 0;

new MutationObserver(() => {
  changes += 1;
}).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

const tagPath = (element: Element | null): string =>
  element === null || element === app()
    ? ""
    : `${tagPath(element.parentElement)}/${element.tagName}.${element.classList[0] ?? ""}`;

const formOf = (element: Element) =>
  [...(element.closest("form")?.querySelectorAll(FIELDS) ?? [])]
    .map((field) => wordsOf(field))
    .join("|");

const keyOf = (element: Element) =>
  `${tagPath(element)}#${wordsOf(element).replaceAll(/\d+/gu, "0")}#${formOf(element)}`;

const shown = (kind: Kind) =>
  [...app().querySelectorAll<HTMLElement>(KINDS[kind])].filter((element) =>
    isDrawn(holderOf(element)),
  );

const shownIn = (area: string) =>
  [...shown("press"), ...shown("type")].filter((element) => element.closest(area) !== null);

const usable = (kind: Kind) => shown(kind).filter((element) => !isOff(element));

function controlsOf(kind: Kind): Array<Control> {
  const all = usable(kind).map((element) => ({
    kind,
    key: keyOf(element),
    name: placeOf(element),
    submits:
      element instanceof HTMLButtonElement && element.form !== null && element.type === "submit",
    chooses: element.matches("select, input"),
  }));

  return [
    ...new Map(all.toReversed().map((control) => [control.key, control])).values(),
  ].toReversed();
}

export const controls = () => [...controlsOf("press"), ...controlsOf("type")];

const find = (key: string) =>
  [...usable("press"), ...usable("type")].find((element) => keyOf(element) === key);

const scrolledBy = (element: Element | null): number =>
  element === null ? 0 : element.scrollTop + scrolledBy(element.parentElement);

function placeNow(element: Element): Place {
  const { left, top, width } = element.getBoundingClientRect();

  return { left, top, width, inside: top + scrolledBy(element.parentElement) };
}

const isOver = (target: Element, hit: Element | null) =>
  hit !== null && (target.contains(hit) || hit.closest("label")?.control === target);

function middleOf(target: Element) {
  const box = target.getBoundingClientRect();

  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

export const isThere = (key: string) => find(key) !== undefined;

export function isFree(key: string): boolean {
  const element = find(key);

  if (element === undefined) return false;

  const target = holderOf(element);

  bringIntoView(target);

  const { x, y } = middleOf(target);
  const hit = document.elementFromPoint(x, y);
  const cover = isOver(target, hit) ? null : floatingParent(hit);

  return cover === null || cover.contains(target);
}

function bringIntoView(target: Element): void {
  const box = target.getBoundingClientRect();
  const { x, y } = middleOf(target);
  const isInside =
    box.top >= 0 &&
    box.left >= 0 &&
    box.bottom <= window.innerHeight &&
    box.right <= window.innerWidth;

  if (!isInside || !isOver(target, document.elementFromPoint(x, y))) {
    target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  }
}

const allControls = () => [...shown("press"), ...shown("type"), ...drawnControls("a[href]")];

function areaOf(element: Element, reach: Reach): Element {
  if (reach === "form") return element.closest("form") ?? element.closest("main") ?? app();

  if (reach === "part") return element.closest(PART) ?? app();

  return (reach === "row" ? element.parentElement : element.closest(GROUP)) ?? app();
}

const heightOf = (element: Element) => element.getBoundingClientRect().height;

const messages = () => drawn().filter((element) => hasText(element));

const lookNow = () =>
  [...app().attributes]
    .flatMap(({ name, value }) => (name.startsWith("data-") ? [`${name}=${value}`] : []))
    .filter((setting) => !setting.startsWith(COLOURS_ONLY))
    .join(" ");

export function aimAt(key: string, reach: Reach): Spot | null {
  const element = find(key);

  if (element === undefined) return null;

  const target = holderOf(element);

  bringIntoView(target);

  const area = areaOf(element, reach);
  const row = element.closest(ROW);
  const scope = element.closest("form, fieldset, [role='dialog'], section, main") ?? app();
  const all = allControls();
  const partsNow = () => [...scope.querySelectorAll(reach === "row" ? CONTROLS : FIELDS)];
  const partsBefore = partsNow();
  const beside = all.filter(
    (other) =>
      other !== element && area.contains(other) && (reach === "part" || other.closest(ROW) === row),
  );

  aimed = {
    element,
    scope,
    hasOtherParts: () => {
      const parts = partsNow();

      return (
        parts.length !== partsBefore.length || parts.some((part) => !partsBefore.includes(part))
      );
    },
    controls: new Set(all),
    floats: new Set(floats()),
    keys: new Set(controls().map((control) => control.key)),
    places: [
      ...(element instanceof HTMLSelectElement || element.ariaExpanded !== null ? [] : [target]),
      ...beside.map((other) => holderOf(other)),
    ].map((each) => [each, placeNow(each)]),
    own: [target, placeNow(target)],
    ownSize: sizeOf(target),
    address: location.href,
    look: lookNow(),
    scrolled: scrolledBy(element.parentElement),
    texts: new Map(messages().map((each) => [each, heightOf(each)])),
  };
  changes = 0;

  const { x, y } = middleOf(target);
  const hit = document.elementFromPoint(x, y);

  return {
    x,
    y,
    under: isOver(target, hit) ? null : hit === null ? "nothing" : placeOf(hit),
  };
}

const sizeOf = (element: Element) => getComputedStyle(element).fontSize;

const lineOf = (element: Element) => {
  const { fontSize, lineHeight } = getComputedStyle(element);

  return px(lineHeight) || px(fontSize) * 1.5;
};

const furtherLines = (known: ReadonlyMap<Element, number>) =>
  messages()
    .filter((element) => !known.has(element))
    .reduce((sum, element) => sum + Math.max(0, heightOf(element) - lineOf(element)), 0);

const isGone = (element: Element) => !element.isConnected || !hasText(element);

const linesThat = (
  known: ReadonlyMap<Element, number>,
  changeOf: (element: Element, was: number) => number,
) =>
  [...known]
    .filter(([element]) => element.closest(CONTROLS) === null)
    .reduce((sum, [element, was]) => sum + changeOf(element, was), 0);

const goneLines = (known: ReadonlyMap<Element, number>) =>
  linesThat(known, (element, was) => (isGone(element) ? was + MESSAGE_GAP : 0));

const replacedLines = (known: ReadonlyMap<Element, number>) =>
  linesThat(known, (element, was) =>
    isGone(element) ? was + MESSAGE_GAP : Math.abs(was - heightOf(element)),
  );

function roomForMessages({ element, texts }: Aimed, hasAnswer: boolean): number {
  if (isChoice(element) && !hasAnswer) return goneLines(texts);

  return isChoice(element) || element instanceof HTMLButtonElement
    ? furtherLines(texts) + replacedLines(texts)
    : 0;
}

export function moved(hasAnswer: boolean): Array<string> {
  if (aimed === null || aimed.address !== location.href) return [];

  const { element: pressed, hasOtherParts, places, scope, scrolled } = aimed;
  const hasScrolled = Math.abs(scrolledBy(pressed.parentElement) - scrolled) > EDGE;

  if (!pressed.isConnected || hasScrolled || (scope.isConnected && hasOtherParts())) {
    return [];
  }

  const [target] = aimed.own;
  const hasNewLook = aimed.look !== lookNow();
  const keepsOwnPlace = floatingParent(target) !== null && aimed.ownSize === sizeOf(target);
  const watched = hasNewLook ? (keepsOwnPlace ? [aimed.own] : []) : places;
  const edge = hasNewLook ? FLOAT_EDGE : EDGE;
  const allowed = edge + roomForMessages(aimed, hasAnswer);

  return watched.flatMap(([element, was]) => {
    if (!element.isConnected || !isDrawn(element)) return [];

    const now = placeNow(element);
    const down = Math.min(Math.abs(now.top - was.top), Math.abs(now.inside - was.inside));
    const across = Math.abs(now.left - was.left);

    return now.width > 0 && (across > edge || down > allowed)
      ? [
          `${placeOf(element)} moved ${(now.left - was.left).toFixed(0)},${(now.top - was.top).toFixed(0)}`,
        ]
      : [];
  });
}

export const hasChanged = () => changes > 0;

const floatingParent = (element: Element | null): Element | null => {
  if (element === null || element === document.body) return null;

  return FLOATING.has(getComputedStyle(element).position) ||
    element.matches(":popover-open, dialog")
    ? element
    : floatingParent(element.parentElement);
};

export function markLayer(): boolean {
  const known = aimed?.controls ?? new Set<Element>();
  const layers = new Set(
    allControls().flatMap((element) => {
      const layer = known.has(element) ? null : floatingParent(element.parentElement);

      return layer === null || layer.contains(aimed?.element ?? null) ? [] : [layer];
    }),
  );

  for (const each of document.querySelectorAll(LAYER)) {
    if (!isDrawn(each)) each.removeAttribute(LAYER_MARK);
  }

  for (const each of layers) each.setAttribute(LAYER_MARK, "");

  return layers.size > 0;
}

const floats = () => drawn().filter((element) => FLOATING.has(getComputedStyle(element).position));

export const hasNewFloat = () =>
  floats().some((element) => !(aimed?.floats.has(element) ?? false) && hasWords(element));

const hasWords = (element: Element) => element.textContent.trim() !== "";

export const hasNewControls = () =>
  allControls().some((element) => !(aimed?.controls.has(element) ?? false));

export const LAYER = `[${LAYER_MARK}]`;

export const layerIsOpen = () => drawnControls(LAYER).length > 0;

export function layerFaults(): Array<Fault> {
  return drawnControls(LAYER).flatMap((element) => {
    const box = element.getBoundingClientRect();

    const { position } = getComputedStyle(element);
    const isPinned = position === "fixed" || scrollerOf(element.parentElement) === null;

    return box.left < -EDGE ||
      box.right > window.innerWidth + EDGE ||
      (isPinned && (box.top < -EDGE || box.bottom > window.innerHeight + EDGE))
      ? [
          {
            rule: "overlay-outside",
            what: `${placeOf(element)} at ${[box.left, box.top, box.right, box.bottom].map((side) => side.toFixed(0)).join(" ")} in ${String(window.innerWidth)}x${String(window.innerHeight)}`,
          },
        ]
      : [];
  });
}

export function revealedControls(): Array<Control> {
  if (aimed === null || aimed.address !== location.href) return [];

  const { keys, look } = aimed;
  const inLayer = new Set(shownIn(LAYER).map((element) => keyOf(element)));

  return controls().filter(({ key }) => !keys.has(key) && (look === lookNow() || inLayer.has(key)));
}

const DIGITS = ["1", "2"];
const LINK_PARTS = ["h", "ttps:", "//", "a", ".example/b"];

const takesDigits = (field: HTMLInputElement | HTMLTextAreaElement) =>
  field.type === "number" || ["decimal", "numeric"].includes(field.inputMode);

const textField = (element: Element | null) =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : null;

export function lettersFor(key: string): ReadonlyArray<string> {
  const field = textField(find(key) ?? null);

  return field !== null && takesDigits(field) ? DIGITS : LINK_PARTS;
}

export function hasTyped(letter: string): boolean {
  const field = textField(document.activeElement);

  return field !== null && field === aimed?.element && field.value.includes(letter);
}

function sampleFor(field: HTMLInputElement | HTMLTextAreaElement): string {
  if (field.type === "url" || field.inputMode === "url") return "https://example.com/hook";

  return takesDigits(field) ? "1" : FILLED_WITH;
}

const isEmptyField = (field: Element): field is HTMLInputElement | HTMLTextAreaElement =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
  field.matches(TYPED) &&
  !field.disabled &&
  field.value === "";

function setProperty(element: Element, name: "value" | "selectedIndex", to: string | number): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), name)?.set?.call(element, to);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

export function fillForm(key: string): boolean {
  const form = find(key)?.closest("form");
  const fields = [...(form?.querySelectorAll(FIELDS) ?? [])].filter((field) => isEmptyField(field));

  for (const field of fields) setProperty(field, "value", sampleFor(field));

  return fields.length > 0;
}

export function optionsOf(key: string): Array<number> {
  const element = find(key);

  return element instanceof HTMLSelectElement
    ? [...element.options].flatMap(({ disabled, index }) => (disabled ? [] : [index]))
    : [];
}

export function chooseOption(option: number): number {
  const element = aimed?.element;

  if (!(element instanceof HTMLSelectElement) || !element.isConnected) return -1;

  const before = element.selectedIndex;

  setProperty(element, "selectedIndex", option);

  return before;
}
