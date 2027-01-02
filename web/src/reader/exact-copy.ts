import { useEffect } from "react";

import { leftOutOfCopy, selectedPart } from "./dom-projection.ts";

interface CopiedPart {
  readonly text: string;
  readonly exact?: string;
  readonly line: number;
}

interface Copied {
  readonly parts: Array<CopiedPart>;
  line: number;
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

function endsOfLines(parts: ReadonlyArray<CopiedPart>) {
  const ends = new Map<number, { readonly first: number; last: number }>();

  parts.forEach(({ text, line }, at) => {
    if (text.trim() === "") return;

    const known = ends.get(line);

    if (known === undefined) ends.set(line, { first: at, last: at });
    else known.last = at;
  });

  return ends;
}

function gapOf(shown: string, within: boolean, spaced: boolean): string {
  return within && shown.includes("\n") ? (spaced ? " " : "") : shown;
}

export function withExactParts(shown: string, parts: ReadonlyArray<CopiedPart>): string {
  const all = parts.map(({ text }) => text).join("");
  const ends = endsOfLines(parts);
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

  for (const [index, { text, exact, line }] of parts.entries()) {
    const start = at + text.search(/\S/u);
    at += text.length;

    if (exact === undefined || text.trim() === "") continue;

    const { inParts, inShown } = placesOf(text);
    const match = inParts.length === inShown.length ? inShown[inParts.indexOf(start)] : undefined;

    if (match === undefined || match.index < done) continue;

    const { first = index, last = index } = ends.get(line) ?? {};
    const before = shown.slice(done, match.index);
    const words = before.trimEnd();
    const end = match.index + match[0].length;
    const after = /^\s*/u.exec(shown.slice(end))?.[0] ?? "";

    copied +=
      words +
      gapOf(before.slice(words.length), first < index, /\s/u.test(all.charAt(start - 1))) +
      exact +
      gapOf(after, index < last, /\s/u.test(all.charAt(at)));
    done = end + after.length;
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

function copyOf(node: Node, range: Range, copied: Copied): Node | null {
  if (!range.intersectsNode(node)) return null;

  if (node instanceof Text) {
    const text = selectedPart(node, range);
    copied.parts.push({ text, line: copied.line });

    return document.createTextNode(text);
  }

  if (!(node instanceof HTMLElement) || leftOutOfCopy(node)) return null;

  const { display, visibility } = getComputedStyle(node);

  if (display === "none" || visibility !== "visible") return null;

  const { exact } = node.dataset;
  const { line } = copied;
  const from = copied.parts.length;
  const isLine = exact === undefined && (node.localName === "br" || !display.startsWith("inline"));

  if (isLine) copied.line += 1;

  const children = Array.from(node.childNodes).flatMap(
    (child) => copyOf(child, range, copied) ?? [],
  );

  if (isLine) copied.line += 1;

  if (exact !== undefined) {
    const text = copied.parts
      .slice(from)
      .map((part) => part.text)
      .join("");

    if (text === node.textContent) {
      copied.parts.splice(from, Infinity, { text, exact, line });

      return document.createTextNode(exact);
    }
  }

  const only = copied.parts.at(from);

  if (
    display.startsWith("inline-") &&
    only?.exact !== undefined &&
    copied.parts.length === from + 1
  ) {
    copied.parts.splice(from, 1, { ...only, line });
    copied.line = line;
  }

  const copy = bareCopy(node);
  copy.append(...children);

  return copy;
}

function selectionRoot({ commonAncestorContainer: node }: Range): Element | null {
  const element = node instanceof Element ? node : node.parentElement;

  return element?.closest("[data-exact]") ?? element;
}

function copiedFrom(range: Range, copied: Copied): ReadonlyArray<Node> {
  const root = selectionRoot(range);

  if (root === null) return [];

  const copy = copyOf(root, range, copied);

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

  const copied: Copied = { parts: [], line: 0 };
  const page = document.createElement("div");
  page.append(...ranges.flatMap((range) => copiedFrom(range, copied)));

  const shown = selection.toString();
  const text = withExactParts(shown, copied.parts);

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
