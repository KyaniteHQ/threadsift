const HEADINGS = "h1, h2, h3, h4, h5, h6, summary";
const NAMED_PARTS = "section[id], div[id], details[id], h2[id], h3[id], h4[id], h5[id], h6[id]";
const TERMS = "dt[id]:not(.label), dfn[id]";
const PAGE_LINKS = 'a[href^="#"]';
const NOTE_LISTS = /^(?:bibliography|citations?|(?:end|foot)?notes?|references?)$/iu;
const DROPPED_LINKS = '[class*="ref" i]:not(.ltx_ref, .reference)';
const NO_PROSE = `${HEADINGS}, sup, nav`;
const REPLIES =
  '#disqus_thread, [id^="comment-"], form[action*="comment"], textarea[name="comment"]';

const SECTION_NUMBER = /^(?:\d+|[A-Z])\.(?:\d+(?:\.\d+)*\.?)?\s/u;
const NOTE_NAME = /anchor|fn|foot|note|ref-link/iu;
const CONTENT_NAME = "entry";
const REPLY_NAME = /comment|discussion|repl/u;
const CONTROL_ADDRESS = /^#(?:content|top|site-content|page-header|main.*)$/iu;
const WORD = /\p{L}{2}/u;
const MAX_LINKED_SHARE = 2 / 3;

type Headings = ReadonlyMap<Element, Element>;

function textOf(node: Node): string {
  return (node.textContent ?? "").trim();
}

function firstText(node: Node): Node | null {
  for (const child of node.childNodes) {
    const found = child.nodeType === 3 ? child : firstText(child);

    if (found !== null && textOf(found) !== "") return found;
  }

  return null;
}

function leadingHeading(element: Element): Element | null {
  const heading = firstText(element)?.parentElement?.closest(HEADINGS) ?? null;

  return heading !== null && element.contains(heading) ? heading : null;
}

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");
}

function isNumbered(heading: Element): boolean {
  return SECTION_NUMBER.test(textOf(heading));
}

function isNamedAfter(heading: Element, id: string): boolean {
  const title = slugOf(textOf(heading));
  const name = slugOf(id);

  return name !== "" && (title === name || title.endsWith(`-${name}`));
}

function isMostlyLinks(element: Element, heading: Element): boolean {
  const linked = [...element.querySelectorAll("a")].reduce(
    (length, link) => length + textOf(link).length,
    0,
  );

  return linked > (textOf(element).length - textOf(heading).length) * MAX_LINKED_SHARE;
}

function isOneOfSeveral(element: Element, headings: Headings): boolean {
  const { previousElementSibling, nextElementSibling, parentElement, children } = element;

  return [previousElementSibling, nextElementSibling, parentElement, ...children].some(
    (near) => near !== null && near.localName === element.localName && headings.has(near),
  );
}

function holdsCaptionedTable(element: Element): boolean {
  const [only, second] = element.children;

  return (
    second === undefined &&
    only?.matches("table") === true &&
    only.querySelector("caption") !== null &&
    !element.hasAttribute("class")
  );
}

function isTextSection(element: Element, headings: Headings, hasReplies: boolean): boolean {
  if (NOTE_LISTS.test(element.id)) return false;

  const heading = headings.get(element);

  if (heading === undefined) return holdsCaptionedTable(element);
  if (isNumbered(heading)) return true;
  if (!isNamedAfter(heading, element.id)) return false;
  if (hasReplies && REPLY_NAME.test(element.id.toLowerCase())) return false;

  return (
    heading === element ||
    (!element.hasAttribute("role") &&
      element.querySelector("form") === null &&
      isOneOfSeveral(element, headings) &&
      !isMostlyLinks(element, heading))
  );
}

function proseChecker(): (link: Element) => boolean {
  const lengths = new Map<Element, number>();

  return (link) => {
    const block = link.closest("p, li, dd, td");

    if (block === null) return false;

    const length = lengths.get(block) ?? textOf(block).length;

    lengths.set(block, length);

    return length > textOf(link).length * 2;
  };
}

function isNoteLink(link: Element): boolean {
  return NOTE_NAME.test(`${link.getAttribute("class") ?? ""} ${link.id}`);
}

function keepLinkWords(document: Document, base: string): void {
  const isInProse = proseChecker();

  const links = [...document.querySelectorAll(PAGE_LINKS)].filter(
    (link) => WORD.test(textOf(link)) && !isNoteLink(link) && link.closest(NO_PROSE) === null,
  );

  for (const link of links) {
    const address = link.getAttribute("href") ?? "";
    const inProse = isInProse(link);

    if (link.matches(DROPPED_LINKS)) link.removeAttribute("class");

    if (inProse && !link.matches(".reference")) link.removeAttribute("id");

    if (inProse && CONTROL_ADDRESS.test(address)) {
      link.setAttribute("href", URL.parse(address, base)?.href ?? address);
    }
  }
}

function keepHeadingWords(document: Document): void {
  for (const heading of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const links = [...heading.querySelectorAll(PAGE_LINKS)].filter(
      (link) => slugOf(textOf(link)) !== "" && !isNoteLink(link),
    );

    const rest = links.reduce((text, link) => text.replace(textOf(link), ""), textOf(heading));

    if (links.length < 2 || WORD.test(rest)) continue;

    for (const link of links) link.replaceWith(...link.childNodes);
  }
}

export function renameContentParts(document: Document, base: string): void {
  const hasReplies = document.querySelector(REPLIES) !== null;
  const parts = [...document.querySelectorAll(NAMED_PARTS)];

  const headings: Headings = new Map(
    parts.flatMap((part) => {
      const heading = leadingHeading(part);

      return heading === null ? [] : [[part, heading]];
    }),
  );

  const sections = parts.filter((part) => isTextSection(part, headings, hasReplies));
  const terms = [...document.querySelectorAll(TERMS)].filter(({ id }) => !NOTE_NAME.test(id));

  for (const [index, element] of [...sections, ...terms].entries()) {
    element.id = `${CONTENT_NAME}${String(index)}`;
  }

  keepHeadingWords(document);
  keepLinkWords(document, base);
}
