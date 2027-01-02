const HEADING_NAMES: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "summary"]);
const BLOCK_NAMES: ReadonlySet<string> = new Set(["p", "li", "dd", "td"]);
const SILENT_NAMES: ReadonlySet<string> = new Set(["script", "style", "template"]);

const LINK_ATTRIBUTES = ["href", "class", "title", "id"] as const;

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
const LAST_PART =
  /^(?:advertisements?|sponsor(?:s|ed)?(?:-.*)?|promoted(?:-.*)?|newsletter|subscribe(?:-.*)?|(?:about-)?(?:the-)?author|see-also|read-(?:next|more|also)|further-reading|(?:related|recommended|latest)-(?:articles?|content|news|posts?|reads?|reading|stories)|more-(?:articles?|posts?|stories|from-.*|like-this))$/u;
const DEFINITION_PANEL_LINKS = ".dfn-panel a[href]";
const SECTION_LINK = /^(?:\p{Lu}\.)?\p{N}[\p{N}.]*$/u;
const NOTE_MARK = /^\[\p{N}{1,4}\]$/u;
const CONTROL_LABEL = /^(?:back|go|jump|return|scroll|skip)-(?:back-)?to-/u;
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
  readonly around: "note" | "nav" | null;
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

function aroundIn(name: string, place: Place): Place["around"] {
  if (name === "sup") return "note";

  return name === "nav" ? "nav" : place.around;
}

function spaced(text: string): string {
  return text.replaceAll(/\s+/gu, " ");
}

function placeIn(element: Element, place: Place): Place {
  const name = element.localName;

  return {
    heading: HEADING_NAMES.has(name) ? element : place.heading,
    block: BLOCK_NAMES.has(name) ? element : place.block,
    around: aroundIn(name, place),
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

  const root = document.firstElementChild;

  if (root !== null) visit(root, { heading: null, block: null, around: null });

  return { measures, links };
}

export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");
}

export function isNamedAfter(heading: Element, id: string): boolean {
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

function isBeforeSection({ nextElementSibling }: Element, { measures }: Survey): boolean {
  return (
    nextElementSibling !== null && (measures.get(nextElementSibling)?.heading ?? null) !== null
  );
}

export function usuallyFollowsArticle(heading: Element): boolean {
  const title = slugOf(textOf(heading));

  return LAST_PART.test(title) || REPLY_NAME.test(title);
}

function isReplyList(element: Element, survey: Survey, hasReplies: boolean): boolean {
  return (
    REPLY_NAME.test(element.id.toLowerCase()) && (hasReplies || !isBeforeSection(element, survey))
  );
}

function isTextSection(element: Element, survey: Survey, hasReplies: boolean): boolean {
  if (NOTE_LISTS.test(element.id)) return false;

  const { length, linked, holdsForm, heading } = survey.measures.get(element) ?? NOTHING;

  if (heading === null || heading === undefined) return holdsCaptionedTable(element);
  if (SECTION_NUMBER.test(textOf(heading))) return true;
  if (!isNamedAfter(heading, element.id)) return false;
  if (LAST_PART.test(slugOf(textOf(heading)))) return false;
  if (isReplyList(element, survey, hasReplies)) return false;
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

function notesOf({ links }: Survey): ReadonlySet<string> {
  return new Set(
    links
      .filter(({ around, text }) => around === "note" || NOTE_MARK.test(text))
      .map(({ link }) => (link.getAttribute("href") ?? "").slice(1)),
  );
}

function endLink(link: Element): void {
  for (const name of LINK_ATTRIBUTES) link.removeAttribute(name);
}

function keepHeadingWords({ links, measures }: Survey): void {
  const named = links.filter(
    ({ heading, link, text }) => heading !== null && slugOf(text) !== "" && !isNoteLink(link),
  );

  for (const [heading, parts] of Map.groupBy(named, (found) => found.heading)) {
    if (heading === null || parts.length < 2) continue;
    if ((measures.get(heading)?.length ?? 0) > MAX_LABEL) continue;

    const title = spaced(textOf(heading));
    const rest = parts.reduce((left, { text }) => left.replace(spaced(text), ""), title);

    if (WORD.test(rest)) continue;

    for (const { link } of parts) endLink(link);
  }
}

function keepLinkWords({ links, measures }: Survey, base: string): void {
  for (const { link, text, heading, block, around: aside } of links) {
    if (heading !== null || aside !== null || isNoteLink(link)) continue;
    if (!WORD.test(text) && !(link.matches(".xref") && SECTION_LINK.test(text))) continue;
    if (CONTROL_LABEL.test(slugOf(text))) continue;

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
  for (const link of document.querySelectorAll(DEFINITION_PANEL_LINKS)) endLink(link);

  const survey = surveyOf(document);
  const hasReplies = document.querySelector(REPLIES) !== null;

  const notes = notesOf(survey);

  const sections = [...document.querySelectorAll(NAMED_PARTS)].filter(
    (part) => !notes.has(part.id) && isTextSection(part, survey, hasReplies),
  );

  const terms = [...document.querySelectorAll(TERMS)].filter(
    ({ id }) => !NOTE_NAME.test(id) && !notes.has(id),
  );

  for (const [index, element] of [...sections, ...terms].entries()) {
    element.id = `${CONTENT_NAME}${String(index)}`;
  }

  keepHeadingWords(survey);
  keepLinkWords(survey, base);
}
