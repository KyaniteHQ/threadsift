import { app, drawnControls, FIELDS, holderOf, isDrawn, px, wordsOf } from "./elements.ts";
import { calm } from "./look.ts";

const PRESSABLE =
  "button, summary, select, [role='button'], [role='switch'], [role='tab'], [role='radio'], [role='menuitem'], [role='menuitemradio'], input[type='checkbox'], input[type='radio']";
const CHOSEN =
  "input[type='radio']:checked, [role='radio'][aria-checked='true'], [role='menuitemradio'][aria-checked='true'], [role='tab'][aria-selected='true'], [aria-current]:not([aria-current='false'])";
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
const SUBMITS =
  "button[type='submit'], button:not([type]), input[type='submit'], input[type='image']";

const digitsAway = (text: string) => text.replaceAll(DIGITS, "0");

const headingFor = (section: Element, element: Element) =>
  [...section.querySelectorAll(HEADING)].find((heading) => {
    const row = heading.closest(ROWS);

    return row === null || row.contains(element);
  });

function headedSection(element: Element, from: Element = element): Element | null {
  const section = from.closest(SECTION);

  if (section?.tagName === "MAIN") return null;
  if (section === null || headingFor(section, element) !== undefined) return section;

  return section.parentElement === null ? null : headedSection(element, section.parentElement);
}

const headingOf = (element: Element) => {
  const section = headedSection(element);
  const heading = section === null ? undefined : headingFor(section, element);

  return heading === undefined || heading.tagName === "H1"
    ? ""
    : digitsAway(heading.textContent.trim().slice(0, 40));
};

const nameOf = (element: Element) => {
  const words = wordsOf(element);

  return words === "" ? element.tagName.toLowerCase() : words;
};

const OPENERS_OWN = "[aria-haspopup], [aria-expanded], [popovertarget], summary";
const CHOICE = "input[type='radio'], [role='radio'], [role='menuitemradio']";

const labelOf = (element: Element) => {
  if (element.matches(CHOICE)) return "choice";

  const name = digitsAway(nameOf(element));
  const title = element.closest(ROWS)?.querySelector(ROW_TITLE)?.textContent.trim() ?? "";

  return title === "" ? name : name.split(digitsAway(title)).join("").trim();
};

const isOneOfSeveral = (element: Element) =>
  element.matches("[aria-pressed='true']") &&
  element.parentElement?.querySelector("[aria-pressed='false']") !== null;

const shapeOf = (element: Element) =>
  `${element.tagName}.${element.classList[0] ?? ""} "${labelOf(element)}"`;

const kindOf = (element: Element) => `${shapeOf(element)} in "${headingOf(element)}"`;

const TOGGLES =
  "[aria-pressed], select, input[type='radio'], [role='radio'], [role='menuitemradio']";

const describedNodes = (element: Element): Array<Element> =>
  [
    ...(element.getAttribute("aria-describedby") ?? "").split(" "),
    element.getAttribute("aria-errormessage") ?? "",
  ].flatMap((id) => {
    const node = id === "" ? null : document.querySelector(`[id="${id}"]`);

    return node !== null && node.textContent.trim() !== "" ? [node] : [];
  });

const textOf = (node: Element) => digitsAway(node.textContent.trim());

const describedTexts = (element: Element): Array<string> =>
  describedNodes(element)
    .filter((node) => isDrawn(node))
    .map((node) => textOf(node));

const enabled = () =>
  [...app().querySelectorAll<HTMLElement>(PRESSABLE)].filter(
    (element) => isDrawn(holderOf(element)) && !element.matches(":disabled"),
  );

const usable = () => enabled().filter((element) => !element.matches(CHOSEN));

export const shapes = (): Array<string> => enabled().map((element) => shapeOf(element));

export const isHeld = (): boolean =>
  pressed !== null &&
  pressed.isConnected &&
  (pressed.matches(":disabled") || pressed.closest("[aria-disabled='true']") !== null);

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
  readonly chosen: boolean;
  readonly shape: string;
  readonly group: string;
}

export const pressables = (): Array<Pressable> =>
  keyed().map(([key, element]) => ({
    key,
    kind: kindOf(element),
    name: nameOf(element),
    blocked: element.closest("[aria-disabled='true']") !== null,
    opens: element.matches(OPENERS_OWN),
    submits: element instanceof HTMLButtonElement,
    chosen: isOneOfSeveral(element),
    shape: shapeOf(element),
    group: element.matches(TOGGLES) ? `choice in "${headingOf(element)}"` : kindOf(element),
  }));

interface Before {
  readonly url: string;
  readonly scrolled: number;
  readonly active: Element | null;
  readonly drawn: string;
}

interface Typed {
  readonly id: string;
  readonly name: string;
  readonly value: string;
}

const counted = { effects: 0 };
let pressed: HTMLElement | null = null;
let before: Before = { url: "", scrolled: 0, active: null, drawn: "" };
let typed: ReadonlyArray<Typed> = [];
let filled: ReadonlySet<string> = new Set();

const PAINTED = [
  "color",
  "background-color",
  "border-top-color",
  "border-top-width",
  "font-size",
  "font-weight",
  "text-decoration-line",
  "opacity",
  "outline-style",
];
const STATED = [
  "aria-pressed",
  "aria-expanded",
  "aria-checked",
  "aria-selected",
  "aria-current",
  "aria-disabled",
  "aria-invalid",
  "disabled",
  "open",
  "src",
  "d",
  "type",
];

const valueOf = (element: Element) => {
  if (element instanceof HTMLInputElement) return `${element.value} ${String(element.checked)}`;

  return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
    ? element.value
    : "";
};

function drawnState(): string {
  const parts = [document.title];

  for (const element of document.body.querySelectorAll("*")) {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);

    if ((box.width === 0 && box.height === 0) || style.visibility === "hidden") continue;

    parts.push(
      [
        element.tagName,
        ...[box.x, box.y, box.width, box.height].map((side) => Math.round(side)),
        ...PAINTED.map((property) => style.getPropertyValue(property)),
        ...STATED.map((name) => element.getAttribute(name) ?? ""),
        valueOf(element),
        ...[...element.childNodes].map((node) =>
          node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "",
        ),
      ].join("|"),
    );
  }

  return parts.join("\n");
}

const ANNOUNCES = "[aria-live], [role='alert'], [role='status'], output";
const spoken: Array<readonly [Element, string]> = [];

const listen = new MutationObserver((records) => {
  for (const { target } of records) {
    const within = target instanceof Element ? target : target.parentElement;
    const region = within?.closest(ANNOUNCES) ?? null;
    const text = region?.textContent.trim() ?? "";

    if (region !== null && text !== "") spoken.push([region, text]);
  }
});

listen.observe(document, { subtree: true, childList: true, characterData: true });

export const heard = (): Array<string> =>
  spoken.flatMap(([region, text]) =>
    region.isConnected && region.textContent.trim() === text ? [digitsAway(text)] : [],
  );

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

function namedFields(): Array<readonly [string, HTMLInputElement | HTMLTextAreaElement]> {
  const seen = new Map<string, number>();

  return textFields(app()).map((field) => {
    const kind = kindOf(field);
    const nth = seen.get(kind) ?? 0;

    seen.set(kind, nth + 1);

    return [`${kind} #${String(nth)}`, field] as const;
  });
}

export function fillBeside(key: string, edits: boolean): number {
  const within = find(key)?.closest("form, section, [role='dialog']");
  const fields = namedFields().filter(([, field]) => within?.contains(field) === true);

  for (const [nth, [, field]] of fields.entries()) {
    if (field.value === "") setValue(field, sampleFor(field, nth));
    else if (edits) setValue(field, `${field.value}1`);
  }

  filled = new Set(fields.map(([id]) => id));

  return filled.size;
}

export function noteTyped(): void {
  typed = namedFields().flatMap(([id, field]) =>
    filled.has(id) ? [{ id, name: wordsOf(field) || field.name, value: field.value }] : [],
  );
}

export function isThere(key: string): boolean {
  return find(key) !== undefined;
}

export function lostTyping(): Array<string> {
  const now = new Map(namedFields());

  return typed.flatMap(({ id, name, value }) => (now.get(id)?.value === value ? [] : [name]));
}

export function press(key: string, times: number): boolean {
  const element = find(key);

  if (element === undefined) return false;

  pressed = element;
  before = {
    url: location.href,
    scrolled: scrolled(),
    active: document.activeElement,
    drawn: drawnState(),
  };
  counted.effects = 0;
  listen.takeRecords();
  spoken.length = 0;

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
    counted.effects > 0 ||
    drawnState() !== before.drawn ||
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

export type Entry = readonly [isSession: boolean, key: string, value: string];

export const entries = (): Array<Entry> =>
  [localStorage, sessionStorage].flatMap((storage) =>
    Object.keys(storage).map(
      (key) => [storage === sessionStorage, key, storage.getItem(key) ?? ""] as const,
    ),
  );

export function keep(held: ReadonlyArray<Entry>): void {
  for (const [isSession, key, value] of held) {
    const storage = isSession ? sessionStorage : localStorage;

    if (storage.getItem(key) === null) storage.setItem(key, value);
  }
}

export const passages = (letters: number): Array<string> =>
  document.body.innerText
    .split("\n")
    .flatMap((line) => (line.length >= letters ? [line.slice(0, letters)] : []));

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

const openedHeadings = () =>
  [...app().querySelectorAll("header :is(h1, h2)[tabindex]")].filter(
    (heading) =>
      isDrawn(heading) &&
      heading.closest("header")?.parentElement?.closest("main, section, article") !== null,
  );

export interface Headings {
  readonly pages: number;
  readonly opened: number;
  readonly untitled: ReadonlyArray<string>;
}

export function headings(): Headings {
  const page = app().querySelector("h1");
  const opened = openedHeadings();
  const title = document.title.toLowerCase();
  const untitled = [...(page === null ? [] : [page]), ...opened].flatMap((heading) => {
    const text = heading.textContent.trim();
    const lead = text.slice(0, TITLE_LETTERS).toLowerCase();

    return lead === "" || title.includes(lead) ? [] : [text];
  });

  return {
    pages: page === null ? 0 : 1,
    opened: opened.length,
    untitled: [...new Set(untitled)],
  };
}

export interface Form {
  readonly at: number;
  readonly checksItself: boolean;
  readonly heading: string;
  readonly required: ReadonlyArray<string>;
  readonly spaced: ReadonlyArray<boolean>;
}

const OWN_PASSWORDS = new Set(["current-password", "new-password"]);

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
            spaced: required.map((field) => OWN_PASSWORDS.has(field.autocomplete)),
          },
        ]
      : [];
  });

export interface FieldState {
  readonly name: string;
  readonly invalid: boolean;
  readonly texts: ReadonlyArray<string>;
  readonly help: ReadonlyArray<string>;
}

export const fieldStates = (at: number): Array<FieldState> => {
  const form = formAt(at);

  return form === undefined
    ? []
    : textFields(form).map((field) => ({
        name: wordsOf(field) || field.name,
        invalid: field.getAttribute("aria-invalid") === "true",
        texts: describedTexts(field),
        help: describedNodes(field).map((node) => textOf(node)),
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

export function fillForm(at: number, nth: number, isBlank: boolean): boolean {
  const form = formAt(at);

  if (form === undefined) return false;

  for (const [index, field] of textFields(form).entries()) setValue(field, sampleFor(field, index));

  const wanted = requiredIn(form)[nth];

  if (wanted === undefined) return false;

  setValue(wanted, isBlank ? BLANK : "");

  return true;
}

export function submitForm(at: number): boolean {
  const form = formAt(at);

  if (form === undefined) return false;

  const submit = [...form.elements].find((element): element is HTMLElement =>
    element.matches(SUBMITS),
  );

  if (submit === undefined) form.requestSubmit();
  else submit.click();

  return true;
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

export interface Opener {
  readonly name: string;
  readonly nth: number;
  readonly declaresPanel: boolean;
}

export function openersDrawn(): Array<Opener> {
  const seen = new Map<string, number>();

  return openers().map((element) => {
    const name = kindOf(element);
    const nth = seen.get(name) ?? 0;

    seen.set(name, nth + 1);

    return { name, nth, declaresPanel: element.matches("[aria-haspopup], [popovertarget]") };
  });
}

export function openerAt({ name, nth }: Opener): { x: number; y: number } | null {
  const element = openers().filter((each) => kindOf(each) === name)[nth];

  element?.scrollIntoView({ block: "center", inline: "center" });

  const box = element?.getBoundingClientRect();

  return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

export function focusInPanel(): string | null {
  const panel = openPanels().at(-1);
  const inside =
    panel === undefined
      ? []
      : drawnControls("a[href], button, input, select, textarea, [role^='menuitem']").filter(
          (element) => panel.contains(element),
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
  openersDrawn,
  panelFocus,
  calm,
  emptyGroups,
  fieldStates,
  fillBeside,
  noteTyped,
  isThere,
  focusField,
  focusScrolls,
  forms,
  hadEffect,
  hasMain,
  heard,
  isHeld,
  shapes,
  longLines,
  lostTyping,
  names,
  headings,
  entries,
  keep,
  passages,
  press,
  pressables,
  rightToLeft,
  searches,
  shownLines,
  spokeNatively,
  stateOf,
  stored,
  submitForm,
  fillForm,
  typedFields,
};

export type ActCheck = typeof actCheck;

Object.assign(window, { actCheck });
