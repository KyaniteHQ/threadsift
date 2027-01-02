import { useEffect } from "react";

import { leftOutOfCopy, selectedPart } from "./dom-projection.ts";

interface CopiedPart {
  readonly text: string;
  readonly exact?: string;
}

const KEPT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "alt",
  "checked",
  "colspan",
  "dir",
  "disabled",
  "lang",
  "rowspan",
  "start",
  "title",
  "type",
]);

const LIST_OR_TABLE = "ul, ol, table, thead, tbody, tr";

function patternOf(shown: string): RegExp {
  const letters = Array.from(shown.replaceAll(/\s/gu, ""));

  return new RegExp(
    letters
      .map((letter) => `\\u{${(letter.codePointAt(0) ?? 0).toString(16)}}`)
      .join(String.raw`\s*`),
    "gu",
  );
}

export function withExactParts(shown: string, parts: ReadonlyArray<CopiedPart>): string {
  const all = parts.map(({ text }) => text).join("");
  const places = new Map<string, { inParts: Array<number>; inShown: Array<RegExpExecArray> }>();

  const placesOf = (text: string) => {
    const known = places.get(text);

    if (known !== undefined) return known;

    const pattern = patternOf(text);
    const found = {
      inParts: Array.from(all.matchAll(pattern), ({ index }) => index),
      inShown: Array.from(shown.matchAll(pattern)),
    };
    places.set(text, found);

    return found;
  };

  let copied = "";
  let done = 0;
  let at = 0;

  for (const { text, exact } of parts) {
    const start = at + text.search(/\S/u);
    at += text.length;

    if (exact === undefined || text.trim() === "") continue;

    const { inParts, inShown } = placesOf(text);
    const match = inParts.length === inShown.length ? inShown[inParts.indexOf(start)] : undefined;

    if (match === undefined || match.index < done) continue;

    copied += shown.slice(done, match.index) + exact;
    done = match.index + match[0].length;
  }

  return copied + shown.slice(done);
}

function bareCopy(element: HTMLElement): HTMLElement {
  const copy = document.createElement(element.localName);

  for (const { name, value } of element.attributes) {
    if (KEPT_ATTRIBUTES.has(name)) copy.setAttribute(name, value);
  }

  if (element instanceof HTMLAnchorElement) copy.setAttribute("href", element.href);
  if (element instanceof HTMLImageElement) copy.setAttribute("src", element.src);

  return copy;
}

function isShown(element: HTMLElement): boolean {
  const { display, visibility } = getComputedStyle(element);

  return display !== "none" && visibility === "visible";
}

function copyOf(node: Node, range: Range, parts: Array<CopiedPart>): Node | null {
  if (!range.intersectsNode(node)) return null;

  if (node instanceof Text) {
    const text = selectedPart(node, range);
    parts.push({ text });

    return document.createTextNode(text);
  }

  if (!(node instanceof HTMLElement) || leftOutOfCopy(node) || !isShown(node)) return null;

  const within: Array<CopiedPart> = [];
  const children = Array.from(node.childNodes).flatMap(
    (child) => copyOf(child, range, within) ?? [],
  );
  const text = within.map((part) => part.text).join("");
  const { exact } = node.dataset;

  if (exact !== undefined && text === node.textContent) {
    parts.push({ text, exact });

    return document.createTextNode(exact);
  }

  parts.push(...within);

  const copy = bareCopy(node);
  copy.append(...children);

  return copy;
}

function selectionRoot({ commonAncestorContainer: node }: Range): Element | null {
  const element = node instanceof Element ? node : node.parentElement;

  return element?.closest("[data-exact]") ?? element;
}

function copiedFrom(range: Range, parts: Array<CopiedPart>): ReadonlyArray<Node> {
  const root = selectionRoot(range);

  if (root === null) return [];

  const copy = copyOf(root, range, parts);

  if (copy === null) return [];
  if (!(copy instanceof HTMLElement)) return [copy];
  if (!copy.matches(LIST_OR_TABLE)) return Array.from(copy.childNodes);

  let whole = copy;

  for (
    let parent = root.parentElement;
    !whole.matches("ul, ol, table") && parent !== null;
    parent = parent.parentElement
  ) {
    const around = bareCopy(parent);
    around.append(whole);
    whole = around;
  }

  return [whole];
}

function copyExactly(event: ClipboardEvent): void {
  const { target, clipboardData } = event;
  const selection = getSelection();

  if (
    event.defaultPrevented ||
    clipboardData === null ||
    selection === null ||
    selection.isCollapsed ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  ) {
    return;
  }

  const ranges = Array.from({ length: selection.rangeCount }, (_, index) =>
    selection.getRangeAt(index),
  );

  if (
    !Array.from(document.querySelectorAll("[data-exact]")).some((formula) =>
      ranges.some((range) => range.intersectsNode(formula)),
    )
  ) {
    return;
  }

  const parts: Array<CopiedPart> = [];
  const page = document.createElement("div");
  page.append(...ranges.flatMap((range) => copiedFrom(range, parts)));

  const shown = selection.toString();
  const text = withExactParts(shown, parts);

  if (text === shown) return;

  clipboardData.setData("text/plain", text);
  clipboardData.setData("text/html", page.innerHTML);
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
