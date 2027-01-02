const PANEL_LINKS = ".dfn-panel a[href]";
const PAGE_LINKS = 'a[href*="#"]';
const MARK = /^\[?\(?\d{1,4}\)?\]?$/u;
const NAMED_RETURN = /^(?:_ftnref|ftnt_ref|cite_ref)/u;
const NOTE_LISTS = "aside.footnote-list, dl.footnote";
const NOTE_MARKS = 'a.footnote-reference, a[role="doc-noteref"]';
const NOTE_LABELS = ":scope > .label, :scope > .backrefs";
const WORD = /\p{L}{2}/u;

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

function isReturn(
  link: Element,
  target: Element,
  named: ReadonlyMap<string, Element>,
  order: ReadonlyMap<Element, number>,
): boolean {
  const mark = target.matches("sup, span") ? target.querySelector(PAGE_LINKS) : target;

  if (mark === null || !mark.matches(PAGE_LINKS) || !MARK.test(textOf(mark))) return false;
  if ((order.get(mark) ?? 0) >= (order.get(link) ?? 0)) return false;

  const note = named.get(targetName(mark));

  if (note === undefined) return false;

  return note.matches("a")
    ? note === link || note.parentElement?.contains(link) === true
    : note.contains(link);
}

function isWordless(target: Element): boolean {
  const text = textOf(target);

  return target.matches("div, li, p") && text !== "" && !WORD.test(text);
}

function isNoNote(link: Element, target: Element, wordless: ReadonlySet<Element>): boolean {
  return (
    target.closest("li")?.parentElement?.contains(link) === true ||
    target.matches("figure, emu-alg li") ||
    target.firstElementChild?.localName === "figure" ||
    wordless.has(target)
  );
}

function renamed(element: Element, name: string, role: string | null): Element {
  const copy = element.ownerDocument.createElement(name);

  copy.append(...element.childNodes);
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

function nameNotes(document: Document): void {
  if (document.querySelector(NOTE_LISTS) === null) return;

  for (const mark of document.querySelectorAll(NOTE_MARKS)) joinMarkWords(mark);

  for (const list of document.querySelectorAll(NOTE_LISTS)) {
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

export function repairNotes(document: Document): void {
  for (const link of document.querySelectorAll(PANEL_LINKS)) link.removeAttribute("href");

  nameNotes(document);

  const links = [...document.querySelectorAll(PAGE_LINKS)];
  const marks = links.filter((link) => MARK.test(textOf(link)));

  if (marks.length < 2) return;

  const named = namedElements(document);
  const order = new Map(links.map((link, index) => [link, index]));

  const targets = new Set(marks.flatMap((link) => named.get(targetName(link)) ?? []));
  const wordless = new Set([...targets].filter((target) => isWordless(target)));

  const falseMarks = marks.filter((link) => {
    const name = targetName(link);
    const target = named.get(name);

    return (
      target !== undefined &&
      !NAMED_RETURN.test(name) &&
      (isNoNote(link, target, wordless) || isReturn(link, target, named, order))
    );
  });

  for (const link of falseMarks) link.removeAttribute("href");
}
