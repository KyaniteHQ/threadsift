import { unitIndexAt } from "../../../src/core/contract/code-points.ts";
import { selectorAt } from "../../../src/core/contract/highlight-anchor.ts";
import type { PlacedSelector } from "../../../src/core/contract/highlight-anchor.ts";
import type { HighlightTarget } from "../../../src/core/contract/highlight-contract.ts";
import { copiedText, holdsDrawn, projectDom } from "./dom-projection.ts";
import { BODY_SELECTOR, targetOfKey } from "./highlight-target.ts";

export interface SelectionDraft {
  readonly target: HighlightTarget;
  readonly selector: PlacedSelector;
  readonly range: Range;
  readonly copied: string;
}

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

function trimmed(text: string, start: number, end: number) {
  const chosen = text.slice(
    unitIndexAt(text, start) ?? text.length,
    unitIndexAt(text, end) ?? text.length,
  );

  const lead = chosen.length - chosen.trimStart().length;
  const trail = chosen.length - chosen.trimEnd().length;

  return { from: start + lead, to: end - trail };
}

export function selectedText(selection: Selection): { body: HTMLElement; range: Range } | null {
  if (selection.rangeCount !== 1 || selection.isCollapsed) return null;

  const selected = selection.getRangeAt(0);
  const body = bodyOfWords(selected);

  return body === null ? null : { body, range: rangeWithin(body, selected) };
}

export function draftOf(selection: Selection): SelectionDraft | null {
  const selected = selectedText(selection);

  if (selected === null) return null;

  const { body, range } = selected;
  const target = targetOfKey(body.dataset["target"] ?? "");
  const projection = projectDom(body);
  const span = projection.spanOf(range);

  if (target === null || span === null) return null;

  const { from, to } = trimmed(projection.text, span.start, span.end);
  const selector = from < to ? selectorAt(projection.text, from, to - from) : null;

  return selector === null
    ? null
    : {
        target,
        selector,
        range,
        copied: holdsDrawn(body, range) ? copiedText(body, range) : selector.exact,
      };
}
