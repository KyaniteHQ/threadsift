import { useEffect } from "react";

import { BODY_SELECTOR } from "./highlight-target.ts";

const PARAGRAPH = "p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, blockquote";

const FORMULA = ".formula";

const IN_LINE = /^(?:inline|ruby|contents|none)/u;

const TRIPLE = 3;

type SelectionStart = Readonly<Pick<Range, "startContainer" | "startOffset">>;

function endsLine(node: Readonly<Node>): boolean {
  if (!(node instanceof Element)) return false;

  return node.matches("br") || !IN_LINE.test(getComputedStyle(node).display);
}

function partOf(paragraph: Element, { startContainer, startOffset }: SelectionStart): Node | null {
  if (startContainer === paragraph) return paragraph.childNodes[startOffset] ?? null;

  let node: Node | null = startContainer;

  while (node !== null && node.parentNode !== paragraph) node = node.parentNode;

  return node;
}

function holdsFormula(node: Readonly<Node>): boolean {
  return node instanceof Element && (node.matches(FORMULA) || node.querySelector(FORMULA) !== null);
}

export function formulaLine(
  paragraph: Element,
  selected: SelectionStart,
): { first: Node; last: Node } | null {
  const part = partOf(paragraph, selected);

  if (part === null || endsLine(part)) return null;

  let first = part;
  let last = part;
  let found = holdsFormula(part);

  for (let node = part.previousSibling; node && !endsLine(node); node = node.previousSibling) {
    first = node;
    found ||= holdsFormula(node);
  }

  for (let node = part.nextSibling; node && !endsLine(node); node = node.nextSibling) {
    last = node;
    found ||= holdsFormula(node);
  }

  return found ? { first, last } : null;
}

function selectWhole({ detail, target }: MouseEvent): void {
  if (detail !== TRIPLE || !(target instanceof Element)) return;

  const paragraph = target.closest(PARAGRAPH);
  const selection = getSelection();

  if (paragraph === null || selection?.rangeCount !== 1) return;
  if (paragraph.closest(BODY_SELECTOR) === null) return;

  const line = formulaLine(paragraph, selection.getRangeAt(0));

  if (line === null) return;

  const range = document.createRange();

  range.setStartBefore(line.first);
  range.setEndAfter(line.last);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function useWholeParagraph(): void {
  useEffect(() => {
    document.addEventListener("click", selectWhole);

    return () => {
      document.removeEventListener("click", selectWhole);
    };
  }, []);
}
