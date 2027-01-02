import { isHidden } from "./article-ends.ts";

const PANEL_LINKS = ".dfn-panel a[href]";
const PAGE_LINKS = 'a[href*="#"]';
const MARK = /^\[?\(?\d{1,4}\)?\]?$/u;
const NAMED_RETURN = /^(?:_ftnref|ftnt_ref|cite_ref)/u;
const NOTE_LISTS = "aside.footnote-list, dl.footnote";
const NOTE_MARKS = 'a.footnote-reference, a[role="doc-noteref"]';
const NOTE_LABELS = ":scope > .label, :scope > .backrefs";
const SIGN = "¶";
const MAX_MARK = 12;

function textOf(node: Node): string {
  return (node.textContent ?? "").trim();
}

function targetName(link: Element): string {
  return (link.getAttribute("href") ?? "").split("#").at(-1) ?? "";
}

function namedElements(document: Document): ReadonlyMap<string, Element> {
  const named = new Map<string, Element>();

  for (const element of document.querySelectorAll("[id], a[name]")) {
    for (const name of [element.id, element.getAttribute("name") ?? ""]) {
      if (name !== "" && !named.has(name)) named.set(name, element);
    }
  }

  return named;
}

function shortText(node: Node): string {
  let text = "";

  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === child.TEXT_NODE) {
      text += (child.textContent ?? "").replaceAll(/\s+/gu, "");
    } else if (child.nodeType === child.ELEMENT_NODE) {
      text += shortText(child);
    }

    if (text.length > MAX_MARK) return text;
  }

  return text;
}

interface Target {
  readonly element: Element;
  readonly text: string;
  readonly mark: Element | null;
}

function targetOf(element: Element): Target {
  const mark = element.matches("sup, span") ? element.querySelector(PAGE_LINKS) : element;
  const isMark = mark !== null && mark.matches(PAGE_LINKS) && MARK.test(shortText(mark));

  return { element, text: shortText(element), mark: isMark ? mark : null };
}

function isReturn(
  link: Element,
  { mark }: Target,
  named: ReadonlyMap<string, Element>,
  order: ReadonlyMap<Element, number>,
): boolean {
  if (mark === null || (order.get(mark) ?? 0) >= (order.get(link) ?? 0)) return false;

  const note = named.get(targetName(mark));

  if (note === undefined) return false;

  return note.matches("a")
    ? note === link || note.parentElement?.contains(link) === true
    : note.contains(link);
}

function isStepBeside(link: Element, target: Element): boolean {
  const step = target.closest("li");

  return (
    step !== null && step !== link.closest("li") && step.parentElement?.contains(link) === true
  );
}

function isNoNote(link: Element, { element, text }: Target): boolean {
  return (
    isStepBeside(link, element) ||
    element.matches("figure, emu-alg li") ||
    element.firstElementChild?.localName === "figure" ||
    (element.matches("div, li, p") && text.replaceAll(SIGN, "") === shortText(link))
  );
}

function renamed(element: Element, name: string, role: string | null): Element {
  const copy = element.ownerDocument.createElement(name);

  while (element.firstChild !== null) copy.append(element.firstChild);
  if (role !== null) copy.setAttribute("role", role);
  element.replaceWith(copy);

  return copy;
}

function clearWords(node: Node): void {
  for (const child of node.childNodes) {
    if (child.nodeType === child.TEXT_NODE) child.textContent = "";
    else clearWords(child);
  }
}

function joinMarkWords(mark: Element): void {
  const [first] = mark.children;

  if (first === undefined) return;

  const words = textOf(mark);

  clearWords(mark);
  first.append(words);
}

function isNoteList(list: Element): boolean {
  const parts = [...list.children];

  const isWhole = list.matches("dl")
    ? parts.length % 2 === 0 &&
      parts.every((part, index) => part.matches(index % 2 === 0 ? "dt.label[id]" : "dd"))
    : parts.every((part) => part.matches("aside.footnote[id]"));

  const isOnlyNotes = [...list.childNodes].every(
    (node) => node.nodeType !== node.TEXT_NODE || textOf(node) === "",
  );

  return isWhole && isOnlyNotes && !parts.some((part) => isHidden(part));
}

function nameNotes(document: Document): void {
  const lists = [...document.querySelectorAll(NOTE_LISTS)].filter((list) => isNoteList(list));

  if (lists.length === 0) return;

  for (const mark of document.querySelectorAll(NOTE_MARKS)) joinMarkWords(mark);

  for (const list of lists) {
    for (const part of list.querySelectorAll(":scope > aside.footnote[id]")) {
      for (const label of part.querySelectorAll(NOTE_LABELS)) clearWords(label);

      renamed(part, "div", "listitem").id = part.id;
    }

    for (const label of list.querySelectorAll(":scope > dt.label[id]")) {
      const words = label.nextElementSibling;

      if (words?.localName !== "dd") continue;

      clearWords(label);
      renamed(words, "div", "listitem").id = label.id;
      renamed(label, "div", null);
    }

    renamed(list, "section", "doc-footnotes");
  }
}

function isOnPage(link: Element, page: string): boolean {
  const address = link.getAttribute("href") ?? "";

  return address.startsWith("#") || URL.parse(address, page)?.href.split("#")[0] === page;
}

export function repairNotes(document: Document, base: string): void {
  for (const link of document.querySelectorAll(PANEL_LINKS)) link.removeAttribute("href");

  nameNotes(document);

  const links = [...document.querySelectorAll(PAGE_LINKS)];
  const page = (URL.parse(base)?.href ?? base).split("#")[0] ?? base;
  const marks = links.filter((link) => MARK.test(textOf(link)) && isOnPage(link, page));

  if (marks.length < 2) return;

  const named = namedElements(document);
  const order = new Map(links.map((link, index) => [link, index]));

  const elements = new Set(marks.flatMap((link) => named.get(targetName(link)) ?? []));
  const targets = new Map([...elements].map((element) => [element, targetOf(element)]));

  const falseMarks = marks.filter((link) => {
    const name = targetName(link);
    const element = named.get(name);
    const target = element === undefined ? undefined : targets.get(element);

    return (
      target !== undefined &&
      !NAMED_RETURN.test(name) &&
      (isNoNote(link, target) || isReturn(link, target, named, order))
    );
  });

  for (const link of falseMarks) link.removeAttribute("href");
}
