import { isNamedAfter, slugOf, usuallyFollowsArticle } from "./article-names.ts";
import { wordCount } from "./word-count.ts";

const SHORT_WORDS = 25;
const ARTICLE_WORDS = 150;
const HEADINGS = "h1, h2, h3, h4, h5, h6";
const AROUND_ARTICLE = "nav, aside, footer, header, form";
const NOT_PART_OF_END = "footer, nav, aside, script, style, template, link, .footnotes, #footnotes";
const CALLS = "form, button, input, select, textarea, iframe";
const CALL_WORDS = /\b(?:newsletter|subscribe|sign[ -]?up)\b/iu;
const HIDDEN =
  '[hidden], [aria-hidden="true"], .hidden, .invisible, [class*=":hidden"], [class*=":invisible"]';
const HIDDEN_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0*)?)\s*(?:!|;|$)/iu;
const FORMULA =
  "math, mjx-container, [data-mathml], [data-math], [data-latex], [data-tex], [class*='katex'], [class*='MathJax']";
const READING_NAMES: ReadonlySet<string> = new Set(["further-reading", "see-also"]);
const NOTES_LABEL = "#footnote-label";
const CONTENT_MARK = "data-mathml";

function textOf(node: Node): string {
  return (node.textContent ?? "").trim();
}

export function isHidden(element: Element): boolean {
  for (let around: Element | null = element; around !== null; around = around.parentElement) {
    if (around.matches(HIDDEN) || HIDDEN_STYLE.test(around.getAttribute("style") ?? "")) {
      return true;
    }
  }

  return false;
}

function isAloneIn(parent: Element, part: Element): boolean {
  let next = part.nextSibling;
  while (next !== null && textOf(next) === "") next = next.nextSibling;
  if (next !== null) return false;

  let previous = part.previousSibling;
  while (previous !== null && textOf(previous) === "") previous = previous.previousSibling;

  return previous === null && parent.localName === "div";
}

function wrapperOf(heading: Element): Element {
  let part = heading;

  while (part.parentElement !== null && isAloneIn(part.parentElement, part)) {
    part = part.parentElement;
  }

  return part;
}

function nextPart(element: Element): Element | null {
  let next = element.nextElementSibling;

  while (next !== null && (next.matches(NOT_PART_OF_END) || textOf(next) === "")) {
    next = next.nextElementSibling;
  }

  return next;
}

function partsAfter(element: Element): ReadonlyArray<Element> {
  const parts: Array<Element> = [];

  for (let next = nextPart(element); next !== null; next = nextPart(next)) parts.push(next);

  return parts;
}

function sectionAround({ parentElement }: Element): Element | null {
  return parentElement?.localName === "section" && nextPart(parentElement) === null
    ? parentElement
    : null;
}

function isAfterArticle(element: Element): boolean {
  let words = 0;

  for (
    let previous = element.previousElementSibling;
    previous !== null && words <= ARTICLE_WORDS;
    previous = previous.previousElementSibling
  ) {
    words += wordCount(textOf(previous));
  }

  return words > ARTICLE_WORDS;
}

function isOfArticle(heading: Element, section: Element | null): boolean {
  return (
    (isNamedAfter(heading, heading.id) || isNamedAfter(heading, section?.id ?? "")) &&
    (READING_NAMES.has(slugOf(textOf(heading))) || !usuallyFollowsArticle(heading)) &&
    heading.closest(AROUND_ARTICLE) === null &&
    !isHidden(heading)
  );
}

function isShortText(part: Element): boolean {
  return (
    wordCount(textOf(part)) <= SHORT_WORDS &&
    !part.matches(`${HEADINGS}, ${CALLS}`) &&
    part.querySelector(`${HEADINGS}, ${CALLS}`) === null &&
    !CALL_WORDS.test(textOf(part))
  );
}

function markContent(parts: ReadonlyArray<Element>, canAddElements: boolean): void {
  if (parts.some((part) => part.matches(FORMULA) || part.querySelector(FORMULA) !== null)) return;

  for (const part of parts) {
    const inner = [...part.querySelectorAll("*")].find(
      (element) => textOf(element) !== "" && !isHidden(element),
    );

    if (inner !== undefined) {
      inner.setAttribute(CONTENT_MARK, "");

      return;
    }
  }

  const first = parts.find((part) => !isHidden(part));

  if (first === undefined || !canAddElements) return;

  const words = first.ownerDocument.createElement("span");

  words.setAttribute(CONTENT_MARK, "");
  words.append(...first.childNodes);
  first.append(words);
}

export function keepShortEnds(document: Document, canAddElements: boolean): void {
  const parts = [...document.querySelectorAll(HEADINGS)].flatMap((heading) =>
    textOf(heading) === "" ? [] : [{ heading, part: wrapperOf(heading) }],
  );

  for (const sections of Map.groupBy(parts, ({ part }) => part.parentElement).values()) {
    const last = sections.at(-1);

    if (last === undefined) continue;

    const section = sectionAround(last.part);

    if (!isOfArticle(last.heading, section)) continue;

    const end = partsAfter(last.part);

    if (
      end.length > 0 &&
      end.every((part) => isShortText(part)) &&
      (isAfterArticle(last.part) || (section !== null && isAfterArticle(section)))
    ) {
      markContent(end, canAddElements);
      last.part.parentElement?.querySelector(NOTES_LABEL)?.setAttribute("hidden", "");
    }
  }
}
