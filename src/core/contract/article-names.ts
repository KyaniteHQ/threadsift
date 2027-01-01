const HEADING_NAMES: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "summary"]);
const BLOCK_NAMES: ReadonlySet<string> = new Set(["p", "li", "dd", "td"]);
const ASIDE_NAMES: ReadonlySet<string> = new Set(["sup", "nav"]);
const SILENT_NAMES: ReadonlySet<string> = new Set(["script", "style", "template"]);

const NAMED_PARTS = "section[id], div[id], details[id], h2[id], h3[id], h4[id], h5[id], h6[id]";
const TERMS = "dt[id]:not(.label), dfn[id]";
const PAGE_LINK = 'a[href^="#"]';
const DROPPED_LINK = '[class*="ref" i]:not(.ltx_ref, .reference)';
const REPLIES =
  '#disqus_thread, [id^="comment-"], form[action*="comment"], textarea[name="comment"]';

const SECTION_NUMBER = /^(?:\d+|[A-Z])\.(?:\d+(?:\.\d+)*\.?)?\s/u;
const NOTE_LISTS = /^(?:bibliography|citations?|(?:end|foot)?notes?|references?)$/iu;
const NOTE_NAME = /anchor|fn|foot|note|ref-link/iu;
const CONTENT_NAME = "entry";
const REPLY_NAME = /comment|discussion|repl/u;
const CONTROL_ADDRESS = /^#(?:content|top|site-content|page-header|main.*)$/iu;
const WORD = /\p{L}{2}/u;
const MAX_LINKED_SHARE = 2 / 3;
const MAX_LABEL = 500;

interface Measure {
  readonly length: number;
  readonly linked: number;
  readonly holdsForm: boolean;
  readonly heading: Element | null | undefined;
}

interface Place {
  readonly heading: Element | null;
  readonly block: Element | null;
  readonly isAside: boolean;
}

interface PageLink extends Place {
  readonly link: Element;
  readonly text: string;
}

interface Survey {
  readonly measures: ReadonlyMap<Element, Measure>;
  readonly links: ReadonlyArray<PageLink>;
}

const NOTHING: Measure = { length: 0, linked: 0, holdsForm: false, heading: undefined };

function textOf(node: Node): string {
  return (node.textContent ?? "").trim();
}

function placeIn(element: Element, place: Place): Place {
  const name = element.localName;

  return {
    heading: HEADING_NAMES.has(name) ? element : place.heading,
    block: BLOCK_NAMES.has(name) ? element : place.block,
    isAside: place.isAside || ASIDE_NAMES.has(name),
  };
}

function joined(first: Measure, second: Measure): Measure {
  return {
    length: first.length + second.length,
    linked: first.linked + second.linked,
    holdsForm: first.holdsForm || second.holdsForm,
    heading: first.heading === undefined ? second.heading : first.heading,
  };
}

function ownMeasure(element: Element, inner: Measure): Measure {
  const name = element.localName;
  const isHeading = HEADING_NAMES.has(name) && inner.length > 0 && inner.length <= MAX_LABEL;

  return {
    length: inner.length,
    linked: name === "a" ? inner.length : inner.linked,
    holdsForm: inner.holdsForm || name === "form",
    heading: isHeading ? element : inner.heading,
  };
}

function surveyOf(document: Document): Survey {
  const measures = new Map<Element, Measure>();
  const links: Array<PageLink> = [];

  function visit(element: Element, place: Place): Measure {
    if (SILENT_NAMES.has(element.localName)) return NOTHING;

    const inside = placeIn(element, place);
    let inner = NOTHING;
    let child = element.firstElementChild;

    for (let node = element.firstChild; node !== null; node = node.nextSibling) {
      if (node === child) {
        inner = joined(inner, visit(child, inside));
        child = child.nextElementSibling;
      } else if (node.nodeType === 3 && textOf(node) !== "") {
        inner = joined(inner, { ...NOTHING, length: textOf(node).length, heading: null });
      }
    }

    const measure = ownMeasure(element, inner);

    measures.set(element, measure);

    if (measure.length <= MAX_LABEL && element.matches(PAGE_LINK)) {
      links.push({ ...place, link: element, text: textOf(element) });
    }

    return measure;
  }

  visit(document.documentElement, { heading: null, block: null, isAside: false });

  return { measures, links };
}

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");
}

function isNamedAfter(heading: Element, id: string): boolean {
  const title = slugOf(textOf(heading));
  const name = slugOf(id);

  return name !== "" && (title === name || title.endsWith(`-${name}`));
}

function isOneOfSeveral(element: Element, { measures }: Survey): boolean {
  const { previousElementSibling, nextElementSibling, parentElement, children } = element;

  return [previousElementSibling, nextElementSibling, parentElement, ...children].some(
    (near) =>
      near !== null &&
      near.id !== "" &&
      near.localName === element.localName &&
      (measures.get(near)?.heading ?? null) !== null,
  );
}

function holdsCaptionedTable(element: Element): boolean {
  const table = element.firstElementChild;

  return (
    element.childElementCount === 1 &&
    table?.localName === "table" &&
    table.firstElementChild?.localName === "caption" &&
    !element.hasAttribute("class")
  );
}

function isTextSection(element: Element, survey: Survey, hasReplies: boolean): boolean {
  if (NOTE_LISTS.test(element.id)) return false;

  const { length, linked, holdsForm, heading } = survey.measures.get(element) ?? NOTHING;

  if (heading === null || heading === undefined) return holdsCaptionedTable(element);
  if (SECTION_NUMBER.test(textOf(heading))) return true;
  if (!isNamedAfter(heading, element.id)) return false;
  if (hasReplies && REPLY_NAME.test(element.id.toLowerCase())) return false;
  if (heading === element) return true;

  return (
    !holdsForm &&
    !element.hasAttribute("role") &&
    linked <= (length - textOf(heading).length) * MAX_LINKED_SHARE &&
    isOneOfSeveral(element, survey)
  );
}

function isNoteLink(link: Element): boolean {
  return NOTE_NAME.test(`${link.getAttribute("class") ?? ""} ${link.id}`);
}

function keepHeadingWords({ links }: Survey): void {
  const named = links.filter(
    ({ heading, link, text }) => heading !== null && slugOf(text) !== "" && !isNoteLink(link),
  );

  for (const [heading, parts] of Map.groupBy(named, (found) => found.heading)) {
    const title = heading === null ? "" : textOf(heading);
    const rest = parts.reduce((left, { text }) => left.replace(text, ""), title);

    if (parts.length < 2 || title.length > MAX_LABEL || WORD.test(rest)) continue;

    for (const { link } of parts) link.replaceWith(...link.childNodes);
  }
}

function keepLinkWords({ links, measures }: Survey, base: string): void {
  for (const { link, text, heading, block, isAside } of links) {
    if (heading !== null || isAside || !WORD.test(text) || isNoteLink(link)) continue;

    const address = link.getAttribute("href") ?? "";
    const around = block === null ? 0 : (measures.get(block)?.length ?? 0);
    const isInProse = around > text.length * 2;

    if (link.matches(DROPPED_LINK)) link.removeAttribute("class");

    if (isInProse && !link.matches(".reference")) link.removeAttribute("id");

    if (isInProse && CONTROL_ADDRESS.test(address)) {
      link.setAttribute("href", URL.parse(address, base)?.href ?? address);
    }
  }
}

export function renameContentParts(document: Document, base: string): void {
  const survey = surveyOf(document);
  const hasReplies = document.querySelector(REPLIES) !== null;

  const sections = [...document.querySelectorAll(NAMED_PARTS)].filter((part) =>
    isTextSection(part, survey, hasReplies),
  );

  const terms = [...document.querySelectorAll(TERMS)].filter(({ id }) => !NOTE_NAME.test(id));

  for (const [index, element] of [...sections, ...terms].entries()) {
    element.id = `${CONTENT_NAME}${String(index)}`;
  }

  keepHeadingWords(survey);
  keepLinkWords(survey, base);
}
