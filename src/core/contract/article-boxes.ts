import { wordCount } from "./word-count.ts";

interface Family {
  readonly boxes: string;
  readonly kindOf: (box: Element) => string | undefined;
  readonly title?: string;
  readonly words?: string;
}

const GITHUB_KINDS: ReadonlyMap<string, string> = new Map([
  ["ghd-alert-accent", "note"],
  ["ghd-alert-success", "tip"],
  ["ghd-alert-done", "important"],
  ["ghd-alert-attention", "warning"],
  ["ghd-alert-danger", "caution"],
]);

const STARLIGHT_KINDS: ReadonlyMap<string, string> = new Map([
  ["starlight-aside--note", "note"],
  ["starlight-aside--tip", "tip"],
  ["starlight-aside--caution", "caution"],
  ["starlight-aside--danger", "danger"],
]);

const GOOGLE_KINDS: ReadonlyMap<string, string> = new Map([
  ["note", "note"],
  ["objective", "note"],
  ["key-term", "note"],
  ["key-point", "important"],
  ["important", "important"],
  ["special", "important"],
  ["deprecated", "warning"],
  ["warning", "warning"],
  ["caution", "caution"],
]);

const CLOUDFLARE_KINDS: ReadonlyMap<string, string> = new Map([
  ["success", "tip"],
  ["warning", "caution"],
  ["danger", "danger"],
]);

const CLOUDFLARE_COLOR = /var\(--nb-(?<name>[a-z]+)\)/u;

const named =
  (kinds: ReadonlyMap<string, string>) =>
  ({ classList }: Readonly<Element>): string | undefined =>
    [...classList].map((name) => kinds.get(name)).find((kind) => kind !== undefined);

const FAMILIES: ReadonlyArray<Family> = [
  { boxes: ".ghd-alert", kindOf: named(GITHUB_KINDS), title: ".ghd-alert-title" },
  {
    boxes: "aside.starlight-aside",
    kindOf: named(STARLIGHT_KINDS),
    title: ".starlight-aside__title",
    words: ".starlight-aside__content",
  },
  {
    boxes: 'aside.aside-card[role="note"]',
    kindOf: (box) => {
      const color = CLOUDFLARE_COLOR.exec(box.getAttribute("style") ?? "")?.groups?.["name"];

      return CLOUDFLARE_KINDS.get(color ?? "");
    },
    title: "p",
    words: ".aside-card-body",
  },
  {
    boxes: [...GOOGLE_KINDS.keys()].map((name) => `aside[class="${name}"]`).join(", "),
    kindOf: named(GOOGLE_KINDS),
  },
  { boxes: "aside.example", kindOf: () => "example", title: ".marker" },
  { boxes: 'aside[id^="section-"], aside:not([class])', kindOf: () => {} },
];

const SHORT_WORDS = 25;
const HEADINGS = "h1, h2, h3, h4, h5, h6";
const NOTES = "#footnotes, .footnotes";
const RFC_PART = /^(?:section-|rfc\.section\.)/u;
const LABEL = /^(?<name>[^:]{1,60}?)\s*(?<colon>:?)$/u;
const NOTE_LABEL = /^\s*note\s*:\s*/iu;
const COLON = /^\s*:\s*/u;

function textOf(node: Readonly<Node>): string {
  return (node.textContent ?? "").trim();
}

function isOfRfc(box: Element): boolean {
  return RFC_PART.test(box.id) || RFC_PART.test(box.firstElementChild?.id ?? "");
}

interface Opening {
  readonly words: ChildNode | undefined;
  readonly bold: Element | undefined;
}

function openingOf(box: Element): Opening {
  const words = [...box.childNodes].find((node) => textOf(node) !== "");
  const element = [...box.children].find((child) => child === words);

  return element === undefined || element.matches("b, strong")
    ? { words, bold: element }
    : openingOf(element);
}

function labelOf(box: Element): Element | null {
  const { words: first, bold: label } = openingOf(box);

  if (label === undefined) {
    if (first !== undefined) {
      first.textContent = (first.textContent ?? "").replace(NOTE_LABEL, "");
    }

    return null;
  }

  if (label.childElementCount > 0) return null;

  const { name, colon } = LABEL.exec(textOf(label))?.groups ?? {};
  const after = label.nextSibling;
  const words = after?.nodeType === after?.TEXT_NODE ? (after?.textContent ?? "") : "";

  if (name === undefined || (colon === "" && !COLON.test(words))) return null;

  label.textContent = name;

  if (colon === "" && after !== null) after.textContent = words.replace(COLON, "");

  return label;
}

function isBeforeShortEnd(box: Element): boolean {
  if (wordCount(textOf(box)) <= SHORT_WORDS) return false;

  let hasHeading = false;

  for (let next = box.nextElementSibling; next !== null; next = next.nextElementSibling) {
    if (next.matches(NOTES)) continue;
    if (wordCount(textOf(next)) > SHORT_WORDS) return false;

    hasHeading ||= next.matches(HEADINGS) || next.querySelector(HEADINGS) !== null;
  }

  return hasHeading;
}

function opened(box: Element): void {
  const plain = box.ownerDocument.createElement("div");

  plain.append(...box.childNodes);
  box.replaceWith(plain);
}

export function nameBoxes(document: Document): void {
  for (const { boxes, kindOf, title, words } of FAMILIES) {
    for (const box of document.querySelectorAll(boxes)) {
      if ((box.className === "" && !isOfRfc(box)) || isBeforeShortEnd(box)) continue;

      if (box.closest("td, th") !== null) {
        opened(box);
        continue;
      }

      const kind = kindOf(box) ?? "note";
      const heading = title === undefined ? labelOf(box) : box.querySelector(title);

      heading?.setAttribute("class", "admonition-title");
      box.setAttribute("class", `admonition ${kind}`);

      if (words !== undefined) {
        box.querySelector(words)?.setAttribute("class", "admonition-content");
      }
    }
  }
}
