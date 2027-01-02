import { BODY_SELECTOR } from "./highlight-target.ts";

function bodyOf(node: Node): HTMLElement | null {
  const element = node instanceof Element ? node : node.parentElement;

  return element?.closest<HTMLElement>(BODY_SELECTOR) ?? null;
}

function holdsWords(range: Range, text: Text): boolean {
  if (!range.intersectsNode(text)) return false;

  const from = text === range.startContainer ? range.startOffset : 0;
  const to = text === range.endContainer ? range.endOffset : text.length;

  return text.data.slice(from, to).trim() !== "";
}

function isReadable({ parentElement }: Text): boolean {
  return (
    parentElement !== null &&
    parentElement.closest("button, [popover]") === null &&
    parentElement.checkVisibility()
  );
}

function bodyOfWords(range: Range): HTMLElement | null {
  const start = bodyOf(range.startContainer);

  if (start !== null && start === bodyOf(range.endContainer)) return start;

  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  let body: HTMLElement | null = null;

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text) || !holdsWords(range, node)) continue;

    const own = bodyOf(node);

    if ((own !== null && own === body) || !isReadable(node)) continue;

    if (own === null || body !== null) return null;

    body = own;
  }

  return body;
}

function rangeWithin(body: Element, range: Range): Range {
  const within = range.cloneRange();

  if (!body.contains(within.startContainer)) within.setStart(body, 0);

  if (!body.contains(within.endContainer)) within.setEnd(body, body.childNodes.length);

  return within;
}

export function selectedText(selection: Selection): { body: HTMLElement; range: Range } | null {
  if (selection.rangeCount !== 1 || selection.isCollapsed) return null;

  const selected = selection.getRangeAt(0);
  const body = bodyOfWords(selected);

  return body === null ? null : { body, range: rangeWithin(body, selected) };
}
