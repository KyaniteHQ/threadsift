import { useEffect } from "react";

import { copiedText, holdsWhole, leftOutOfCopy } from "./dom-projection.ts";
import { selectedText } from "./selected-text.ts";

const EXACT = "[data-exact]";

function copiedHtml(formulas: ReadonlyArray<HTMLElement>, range: Range): string {
  const page = document.createElement("div");
  page.append(range.cloneContents());

  page.querySelectorAll<HTMLElement>(EXACT).forEach((copy, at) => {
    const formula = formulas[at];

    if (formula !== undefined && holdsWhole(range, formula)) {
      copy.replaceWith(formula.dataset["exact"] ?? "");
    }
  });

  for (const part of page.querySelectorAll<HTMLElement>("*")) {
    if (part instanceof HTMLElement && leftOutOfCopy(part)) part.remove();
  }

  for (const mark of page.querySelectorAll("mark")) mark.replaceWith(...mark.childNodes);
  for (const link of page.querySelectorAll("a")) link.setAttribute("href", link.href);
  for (const picture of page.querySelectorAll("img")) picture.setAttribute("src", picture.src);

  const { commonAncestorContainer: around } = range;
  const isCut = around instanceof Element && around.matches("table, thead, tbody, tr");

  return isCut ? `<table>${page.innerHTML}</table>` : page.innerHTML;
}

function copyExactly(event: ClipboardEvent): void {
  const { target, clipboardData } = event;
  const selection = getSelection();
  const selected = selection === null ? null : selectedText(selection);

  if (
    clipboardData === null ||
    selected === null ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  ) {
    return;
  }

  const { body, range } = selected;
  const { commonAncestorContainer: common } = range;
  const inner = common instanceof Element ? common : common.parentElement;
  const around = inner?.closest<HTMLElement>(EXACT);

  if (around && holdsWhole(range, around)) range.selectNode(around);

  const formulas = Array.from(body.querySelectorAll<HTMLElement>(EXACT)).filter((formula) =>
    range.intersectsNode(formula),
  );

  if (!formulas.some((formula) => holdsWhole(range, formula))) return;

  clipboardData.setData("text/plain", copiedText(body, range));
  clipboardData.setData("text/html", copiedHtml(formulas, range));
  event.preventDefault();
}

export function useExactCopy(): void {
  useEffect(() => {
    document.addEventListener("copy", copyExactly);

    return () => {
      document.removeEventListener("copy", copyExactly);
    };
  }, []);
}
