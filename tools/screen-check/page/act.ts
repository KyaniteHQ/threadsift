import { app, drawnControls, FIELDS, holderOf, isDrawn, px, wordsOf } from "./elements.ts";
import { calm } from "./look.ts";

const PRESSABLE =
  "button, summary, select, [role='button'], [role='switch'], [role='tab'], [role='radio'], [role='menuitem'], [role='menuitemradio'], input[type='checkbox'], input[type='radio']";
const CHOSEN =
  "[aria-pressed='true'], [aria-selected='true'], [aria-checked='true'], [aria-current]:not([aria-current='false']), input:checked";
const TYPED = `:is(${FIELDS}):not(select, [readonly], [type='file'])`;
const SECTION = "section, form, fieldset, [role='dialog'], nav, header, aside, main";
const HEADING = "h1, h2, h3, legend";
const NAMED = "button, a[href], [role='button'], summary";
const ROWS = "li, article, tr";
const GROUPS =
  "fieldset[aria-labelledby], [role='group'][aria-labelledby], section[aria-labelledby]";
const HEADINGS = "h2, h3, h4, h5, h6, legend";
const CONTENT = "input, button, select, textarea, a[href], img";
const HIDDEN = ".vh, [aria-hidden='true']";
const HEBREW = /\p{Script=Hebrew}/u;
const DIGITS = /\d+/gu;
const LINE_LETTERS = 90;
const LETTER_WIDTH = 0.47;
const PARAGRAPH = 40;
const SHARES = [0.3, 0.7];
const SLIP = 2;
const TITLE_LETTERS = 30;
const ROW_TITLE = "h1, h2, h3, h4, a[href]";
const BLANK = "   ";

const digitsAway = (text: string) => text.replaceAll(DIGITS, "0");

function headedSection(element: Element | null): Element | null {
  const section = element?.closest(SECTION) ?? null;

  return section === null || section.querySelector(HEADING) !== null
    ? section
    : headedSection(section.parentElement);
}

const headingOf = (element: Element) =>
  digitsAway(headedSection(element)?.querySelector(HEADING)?.textContent.trim().slice(0, 40) ?? "");

const nameOf = (element: Element) => {
  const words = wordsOf(element);

  return words === "" ? element.tagName.toLowerCase() : words;
};

const OPENERS_OWN = "[aria-haspopup], [aria-expanded], [popovertarget], summary";
const ROW = "li, article, tr";
const CHOICE = "[aria-pressed], input[type='radio'], [role='radio'], [role='menuitemradio']";

const labelOf = (element: Element) => {
  if (element.matches(CHOICE)) return "choice";

  const name = digitsAway(nameOf(element));

  return element.closest(ROW) === null ? name : (name.split(" ")[0] ?? name);
};

const kindOf = (element: Element) =>
  `${element.tagName}.${element.classList[0] ?? ""} "${labelOf(element)}" in "${headingOf(element)}"`;

const describedTexts = (element: Element): Array<string> =>
  [
    ...(element.getAttribute("aria-describedby") ?? "").split(" "),
    element.getAttribute("aria-errormessage") ?? "",
  ].flatMap((id) => {
    const node = id === "" ? null : document.querySelector(`[id="${id}"]`);
    const text = node?.textContent.trim() ?? "";

    return node !== null && text !== "" && isDrawn(node) ? [digitsAway(text)] : [];
  });

const usable = () =>
  [...app().querySelectorAll<HTMLElement>(PRESSABLE)].filter(
    (element) =>
      isDrawn(holderOf(element)) && !element.matches(":disabled") && !element.matches(CHOSEN),
  );

function keyed(): Array<readonly [string, HTMLElement]> {
  const seen = new Map<string, number>();

  return usable().map((element) => {
    const kind = kindOf(element);
    const nth = seen.get(kind) ?? 0;

    seen.set(kind, nth + 1);

    return [`${kind} #${String(nth)}`, element] as const;
  });
}

const find = (key: string) => keyed().find(([each]) => each === key)?.[1];

export interface Pressable {
  readonly key: string;
  readonly kind: string;
  readonly name: string;
  readonly blocked: boolean;
  readonly opens: boolean;
  readonly submits: boolean;
}

export const pressables = (): Array<Pressable> =>
  keyed().map(([key, element]) => ({
    key,
    kind: kindOf(element),
    name: nameOf(element),
    blocked: element.closest("[aria-disabled='true']") !== null,
    opens: element.matches(OPENERS_OWN),
    submits: element instanceof HTMLButtonElement,
  }));

interface Before {
  readonly url: string;
  readonly scrolled: number;
  readonly active: Element | null;
}

const counted = { effects: 0 };
let pressed: HTMLElement | null = null;
let before: Before = { url: "", scrolled: 0, active: null };
let typed: Array<readonly [HTMLInputElement | HTMLTextAreaElement, string]> = [];

const watch = new MutationObserver((records) => {
  counted.effects += records.length;
});

watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

const count = () => {
  counted.effects += 1;
};

for (const event of ["toggle", "invalid", "close", "cancel"]) {
  document.addEventListener(event, count, { capture: true });
}

Object.defineProperty(navigator.clipboard, "writeText", {
  configurable: true,
  value: () => {
    count();

    return Promise.resolve();
  },
});

const scrolled = () =>
  [...document.querySelectorAll("*")].reduce((sum, element) => sum + element.scrollTop, 0);

const isTextField = (field: Element): field is HTMLInputElement | HTMLTextAreaElement =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;

const textFields = (within: Element) =>
  [...within.querySelectorAll(TYPED)].flatMap((field) =>
    isTextField(field) && isDrawn(field) ? [field] : [],
  );

function sampleFor(field: HTMLInputElement | HTMLTextAreaElement, nth: number): string {
  if (field.type === "url" || field.inputMode === "url") return "https://typed.example/hook";

  if (field.type === "number" || ["decimal", "numeric"].includes(field.inputMode)) {
    return String(nth + 3);
  }

  return `typed/value-${String(nth)}-1234567890`;
}

function setValue(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

export function fillBeside(key: string): number {
  const within = find(key)?.closest("form, section, [role='dialog']");
  const fields = within === null || within === undefined ? [] : textFields(within);

  typed = fields.map((field, nth) => {
    if (field.value === "") setValue(field, sampleFor(field, nth));

    return [field, field.value] as const;
  });

  return typed.length;
}

export const lostTyping = (): Array<string> =>
  typed.flatMap(([field, value]) =>
    field.isConnected && isDrawn(field) && field.value !== value
      ? [wordsOf(field) || field.name]
      : [],
  );

export function press(key: string, times: number): boolean {
  const element = find(key);

  if (element === undefined) return false;

  pressed = element;
  before = { url: location.href, scrolled: scrolled(), active: document.activeElement };
  watch.takeRecords();
  counted.effects = 0;

  if (element instanceof HTMLSelectElement) {
    element.selectedIndex = (element.selectedIndex + 1) % Math.max(1, element.options.length);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));

    return true;
  }

  for (let time = 0; time < times; time += 1) element.click();

  return true;
}

export function hadEffect(): boolean {
  const now = document.activeElement;

  return (
    counted.effects + watch.takeRecords().length > 0 ||
    location.href !== before.url ||
    Math.abs(scrolled() - before.scrolled) > SLIP ||
    (now !== before.active && now !== pressed && now !== document.body) ||
    (pressed !== null &&
      describedTexts(pressed).length > 0 &&
      pressed.closest("[aria-disabled='true']") !== null)
  );
}

export const shownLines = (): Array<string> =>
  document.body.innerText.split("\n").flatMap((line) => {
    const text = digitsAway(line.trim());

    return text === "" ? [] : [text];
  });

export const stored = (markers: ReadonlyArray<string>): Array<string> =>
  [localStorage, sessionStorage].flatMap((storage) =>
    Object.keys(storage).flatMap((key) => {
      const entry = key + (storage.getItem(key) ?? "");

      return markers.some((marker) => entry.includes(marker))
        ? [
            `${storage === localStorage ? "localStorage" : "sessionStorage"} ${digitsAway(key.replaceAll(/[0-9a-f]{20,}/gu, "id"))}`,
          ]
        : [];
    }),
  );

export interface Looked {
  readonly seen: number;
  readonly found: ReadonlyArray<readonly [rule: string, what: string]>;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

function visibleTexts(element: Element) {
  const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const texts: Array<{ readonly text: string; readonly box: DOMRect }> = [];

  for (let node = nodes.nextNode(); node !== null; node = nodes.nextNode()) {
    const parent = node.parentElement;
    const text = node.textContent ?? "";

    if (text.trim() === "" || parent === null || parent.closest(HIDDEN) !== null) continue;

    const range = document.createRange();

    range.selectNodeContents(node);

    const box = range.getBoundingClientRect();

    if (box.width >= SLIP && isDrawn(parent)) texts.push({ text, box });
  }

  return texts;
}

function givenName(element: Element): string | null {
  const by = element.getAttribute("aria-labelledby");

  return by === null
    ? element.getAttribute("aria-label")
    : by
        .split(" ")
        .map((id) => document.querySelector(`#${id}`)?.textContent ?? "")
        .join(" ");
}

const isGlued = (
  element: Element,
  one: { text: string; box: DOMRect },
  next: { text: string; box: DOMRect },
) =>
  Math.abs(one.box.top - next.box.top) < SLIP * 3 &&
  next.box.left - one.box.right >= SLIP + 1 &&
  !/\s$/u.test(one.text) &&
  !/^\s/u.test(next.text) &&
  element.textContent.includes(one.text + next.text);

export function names(): Looked {
  const found: Array<readonly [string, string]> = [];
  const controls = drawnControls(NAMED);
  const rows = new Map<string, Set<Element>>();

  for (const element of controls) {
    const texts = visibleTexts(element);
    const given = givenName(element);
    const name = words(given ?? element.textContent);
    const shown = words(texts.map(({ text }) => text).join(" "));
    const row = element.closest(ROWS);

    const rowTitle = words(row?.querySelector(ROW_TITLE)?.textContent ?? "");
    const namesItsRow = rowTitle !== "" && name.includes(rowTitle);

    if (row !== null && element.tagName !== "A" && name !== "" && !namesItsRow) {
      rows.set(name, (rows.get(name) ?? new Set<Element>()).add(row));
    }

    if (given !== null && !name.includes(shown)) {
      found.push([
        "label-in-name",
        `${kindOf(element)} shows "${digitsAway(shown)}" and is named "${digitsAway(name)}"`,
      ]);
    }

    if (given !== null) continue;

    for (const [index, next] of texts.entries()) {
      const one = texts[index - 1];

      if (one !== undefined && isGlued(element, one, next)) {
        found.push([
          "glued-name",
          `${kindOf(element)} is named with "${digitsAway(one.text + next.text)}" run together`,
        ]);
      }
    }
  }

  for (const [name, held] of rows) {
    if (held.size > 1) {
      found.push(["same-name", `buttons of different rows are all named "${digitsAway(name)}"`]);
    }
  }

  return { seen: controls.length, found };
}

export function rightToLeft(): Looked {
  const found: Array<readonly [string, string]> = [];
  const own = [...app().querySelectorAll("*")].filter(
    (element) =>
      isDrawn(element) &&
      element.closest(HIDDEN) === null &&
      (isTextField(element)
        ? HEBREW.test(element.value)
        : [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && HEBREW.test(node.textContent ?? ""),
          )),
  );

  for (const element of own) {
    if (getComputedStyle(element).direction !== "rtl") {
      found.push([
        "left-to-right",
        `${element.tagName.toLowerCase()}.${element.classList[0] ?? ""} draws stored right-to-left text from left to right`,
      ]);
    }
  }

  return { seen: own.length, found };
}

export function longLines(): Looked {
  const found: Array<readonly [string, string]> = [];
  const paragraphs = [...app().querySelectorAll("p, li, dd, blockquote, figcaption, small")].filter(
    (element) =>
      isDrawn(element) &&
      getComputedStyle(element).webkitLineClamp === "none" &&
      [...element.childNodes]
        .map((node) => (node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : ""))
        .join("")
        .trim().length >= PARAGRAPH,
  );

  for (const element of paragraphs) {
    const length = element.textContent.trim().length;
    const { width } = element.getBoundingClientRect();
    const fits = width / (px(getComputedStyle(element).fontSize) * LETTER_WIDTH);
    const letters = Math.round(Math.min(length, fits));

    if (letters > LINE_LETTERS) {
      found.push([
        "long-line",
        `${element.tagName.toLowerCase()}.${element.classList[0] ?? ""} runs about ${String(letters)} letters a line`,
      ]);
    }
  }

  return { seen: paragraphs.length, found };
}

const isPinned = (element: Element | null, scrollers: ReadonlyArray<Element>): boolean =>
  element !== null &&
  !scrollers.includes(element) &&
  (["sticky", "fixed"].includes(getComputedStyle(element).position) ||
    isPinned(element.parentElement, scrollers));

function isInView(element: Element, scrollers: ReadonlyArray<Element>): boolean {
  const box = element.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

  if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
    return false;
  }
  if (hit === null || !element.contains(hit)) return false;

  return (
    isPinned(element, scrollers) ||
    scrollers.every((scroller) => {
      if (!scroller.contains(element) || scroller === document.scrollingElement) return true;

      const frame = scroller.getBoundingClientRect();
      const style = getComputedStyle(scroller);

      return (
        box.top >= frame.top + px(style.scrollPaddingTop) &&
        box.bottom <= frame.bottom - px(style.scrollPaddingBottom)
      );
    })
  );
}

export function focusScrolls(): Looked {
  const found: Array<readonly [string, string]> = [];
  const scrollers = [...document.querySelectorAll("*")].filter(
    (element) =>
      element.scrollHeight > element.clientHeight + PARAGRAPH &&
      (element === document.scrollingElement ||
        ["auto", "scroll"].includes(getComputedStyle(element).overflowY)),
  );
  const starts = scrollers.map((scroller) => scroller.scrollTop);
  let seen = 0;

  for (const share of scrollers.length === 0 ? [] : SHARES) {
    for (const scroller of scrollers) {
      scroller.scrollTop = Math.round((scroller.scrollHeight - scroller.clientHeight) * share);
    }

    for (const element of drawnControls(
      "a[href], button, input, textarea, select, summary, [tabindex='0']",
    )) {
      if (!isInView(element, scrollers)) continue;

      const places = scrollers.map((scroller) => scroller.scrollTop);

      element.focus();
      seen += 1;

      if (
        scrollers.some(
          (scroller, index) => Math.abs(scroller.scrollTop - (places[index] ?? 0)) > SLIP,
        )
      ) {
        found.push([
          "focus-scrolls",
          `focusing ${kindOf(element)}, which is in view, scrolls the page`,
        ]);
      }

      element.blur();
      for (const [index, scroller] of scrollers.entries()) scroller.scrollTop = places[index] ?? 0;
    }
  }

  for (const [index, scroller] of scrollers.entries()) scroller.scrollTop = starts[index] ?? 0;

  return { seen, found };
}

export function emptyGroups(): Looked {
  const labelled = [...document.querySelectorAll(GROUPS)].flatMap((group) => {
    const [first = ""] = (group.getAttribute("aria-labelledby") ?? "").split(" ");
    const label = document.querySelector(`[id="${first}"]`);

    return label === null ? [] : [label];
  });
  const labels = [...new Set([...document.querySelectorAll(HEADINGS), ...labelled])].filter(
    (label) => isDrawn(label),
  );
  const empty = labels.filter((label) => {
    const group =
      label.closest("fieldset, section, [role='group'], details") ?? label.parentElement;
    const nodes = document.createTreeWalker(
      group ?? label,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );

    for (let node = nodes.nextNode(); node !== null; node = nodes.nextNode()) {
      if (label.contains(node)) continue;

      const parent = node.parentElement;

      if (
        node.nodeType === Node.TEXT_NODE &&
        (node.textContent ?? "").trim() !== "" &&
        parent !== null &&
        isDrawn(parent)
      ) {
        return false;
      }

      if (node instanceof Element && node.matches(CONTENT) && isDrawn(node)) return false;
    }

    return true;
  });

  return {
    seen: labels.length,
    found: empty.map((label) => [
      "empty-group",
      `the label "${digitsAway(label.textContent.trim())}" stands over nothing after a search that matches nothing`,
    ]),
  };
}

export const hasMain = (): boolean => document.querySelector("main") !== null;

export function untitled(): string | null {
  const heading = app().querySelector("h1")?.textContent.trim() ?? "";
  const lead = heading.slice(0, TITLE_LETTERS).toLowerCase();

  return lead === "" || document.title.toLowerCase().includes(lead) ? null : heading;
}

export const pageHeadings = (): number => app().querySelectorAll("h1").length;

export interface Form {
  readonly at: number;
  readonly checksItself: boolean;
  readonly heading: string;
  readonly required: ReadonlyArray<string>;
}

const formAt = (at: number) => app().querySelectorAll("form")[at];

const requiredIn = (form: Element) => textFields(form).filter((field) => field.required);

export const forms = (): Array<Form> =>
  [...app().querySelectorAll("form")].flatMap((form, at) => {
    const required = requiredIn(form);

    return required.length > 0 && isDrawn(form)
      ? [
          {
            at,
            checksItself: !form.noValidate,
            heading: headingOf(form),
            required: required.map((field) => wordsOf(field) || field.name),
          },
        ]
      : [];
  });

export interface FieldState {
  readonly name: string;
  readonly invalid: boolean;
  readonly texts: ReadonlyArray<string>;
}

export const fieldStates = (at: number): Array<FieldState> => {
  const form = formAt(at);

  return form === undefined
    ? []
    : textFields(form).map((field) => ({
        name: wordsOf(field) || field.name,
        invalid: field.getAttribute("aria-invalid") === "true",
        texts: describedTexts(field),
      }));
};

const bubbles: Array<Event> = [];

document.addEventListener(
  "invalid",
  (event) => {
    bubbles.push(event);
  },
  { capture: true },
);

export const spokeNatively = (): boolean =>
  bubbles.splice(0).some((event) => !event.defaultPrevented);

export function submitWithout(at: number, nth: number, isBlank: boolean): boolean {
  const form = formAt(at);

  if (form === undefined) return false;

  for (const [index, field] of textFields(form).entries()) setValue(field, sampleFor(field, index));

  const wanted = requiredIn(form)[nth];

  if (wanted === undefined) return false;

  setValue(wanted, isBlank ? BLANK : "");

  const submit = form.querySelector<HTMLButtonElement>("button[type='submit'], button:not([type])");

  submit?.click();

  return submit !== null;
}

export const stateOf = (at: number, nth: number) => {
  const form = formAt(at);
  const field = form === undefined ? undefined : requiredIn(form)[nth];

  return field === undefined
    ? null
    : { invalid: field.getAttribute("aria-invalid") === "true", texts: describedTexts(field) };
};

export const typedFields = (): Array<string> =>
  textFields(app()).map((field, nth) => `${kindOf(field)} #${String(nth)}`);

export function focusField(nth: number): void {
  const field = textFields(app())[nth];

  field?.focus();
  field?.select();
}

export const searches = (): number => {
  const fields = textFields(app()).filter(
    (field) => field.type === "search" || field.closest("search, [role='search']") !== null,
  );

  for (const field of fields) setValue(field, "zzqqxx-nothing");

  return fields.length;
};

const PANELS = "[role='dialog'], dialog[open], [popover], [role='menu']";
const OPENERS = "button[aria-haspopup], button[aria-expanded='false'], button[popovertarget]";

const openPanels = () =>
  [...document.querySelectorAll(PANELS)].filter(
    (panel) => isDrawn(panel) && (!panel.hasAttribute("popover") || panel.matches(":popover-open")),
  );

const openers = () => drawnControls(OPENERS);

export const openerNames = (): Array<string> => openers().map((element) => kindOf(element));

export function openerAt(nth: number): { x: number; y: number } | null {
  const box = openers()[nth]?.getBoundingClientRect();

  return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

export function focusInPanel(): string | null {
  const panel = openPanels().at(-1);
  const inside =
    panel === undefined
      ? []
      : drawnControls("a[href], button, input, select, textarea").filter((element) =>
          panel.contains(element),
        );
  const last = inside.at(-1);

  last?.focus();

  return last === undefined || document.activeElement !== last ? null : kindOf(last);
}

export function panelFocus(): "closed" | "lost" | "out-of-view" | "kept" {
  const element = document.activeElement;

  if (openPanels().length === 0) return "closed";
  if (element === null || element === document.body) return "lost";

  const box = element.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

  return hit !== null && (element.contains(hit) || hit.contains(element)) ? "kept" : "out-of-view";
}

const actCheck = {
  focusInPanel,
  openerAt,
  openerNames,
  panelFocus,
  calm,
  emptyGroups,
  fieldStates,
  fillBeside,
  focusField,
  focusScrolls,
  forms,
  hadEffect,
  hasMain,
  longLines,
  lostTyping,
  names,
  pageHeadings,
  press,
  pressables,
  rightToLeft,
  searches,
  shownLines,
  spokeNatively,
  stateOf,
  stored,
  submitWithout,
  typedFields,
  untitled,
};

export type ActCheck = typeof actCheck;

Object.assign(window, { actCheck });
