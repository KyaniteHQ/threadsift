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
  '[hidden], [aria-hidden="true"], .hidden, .invisible, [style*="display:none"], [style*="display: none"]';
const READING_NAMES: ReadonlySet<string> = new Set(["further-reading", "see-also"]);
const NOTES_LABEL = "#footnote-label";
const CONTENT_MARK = "data-mathml";

function textOf(node: Node): string {
  return (node.textContent ?? "").trim();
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

function partsAfter(element: Element): ReadonlyArray<Element> {
  const parts: Array<Element> = [];

  for (let next = element.nextElementSibling; next !== null; next = next.nextElementSibling) {
    if (!next.matches(NOT_PART_OF_END) && textOf(next) !== "") parts.push(next);
  }

  return parts;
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

function isOfArticle(heading: Element): boolean {
  return (
    isNamedAfter(heading, heading.id) &&
    (READING_NAMES.has(slugOf(textOf(heading))) || !usuallyFollowsArticle(heading)) &&
    heading.closest(AROUND_ARTICLE) === null
  );
}

function isShortText(part: Element): boolean {
  return (
    wordCount(textOf(part)) <= SHORT_WORDS &&
    !part.matches(`${HEADINGS}, ${CALLS}, ${HIDDEN}`) &&
    part.querySelector(`${HEADINGS}, ${CALLS}`) === null &&
    !CALL_WORDS.test(textOf(part))
  );
}

function markContent(parts: ReadonlyArray<Element>, canAddElements: boolean): void {
  for (const part of parts) {
    const inner = [...part.querySelectorAll("*")].find(
      (element) => textOf(element) !== "" && element.closest(HIDDEN) === null,
    );

    if (inner !== undefined) {
      inner.setAttribute(CONTENT_MARK, "");

      return;
    }
  }

  const [first] = parts;

  if (first === undefined || !canAddElements) return;

  const words = first.ownerDocument.createElement("span");

  words.setAttribute(CONTENT_MARK, "");
  words.append(...first.childNodes);
  first.append(words);
}

export function keepShortEnds(document: Document, canAddElements: boolean): void {
  const parts = [...document.querySelectorAll(HEADINGS)].map((heading) => ({
    heading,
    part: wrapperOf(heading),
  }));

  for (const sections of Map.groupBy(parts, ({ part }) => part.parentElement).values()) {
    const last = sections.at(-1);

    if (last === undefined || !isOfArticle(last.heading)) continue;

    const end = partsAfter(last.part);

    if (end.length > 0 && end.every((part) => isShortText(part)) && isAfterArticle(last.part)) {
      markContent(end, canAddElements);
      last.part.parentElement?.querySelector(NOTES_LABEL)?.setAttribute("hidden", "");
    }
  }
}
