import { codePointCount, unitIndexAt } from "./code-points.ts";

export const CONTEXT_CODE_POINTS = 32;

interface Selector {
  readonly exact: string;
  readonly prefix: string;
  readonly suffix: string;
}

export interface PlacedSelector extends Selector {
  readonly hint: number;
}

export type Anchor =
  | { readonly status: "attached"; readonly start: number }
  | { readonly status: "gone" }
  | { readonly status: "ambiguous" };

function contextBefore(text: string, end: number): string {
  const window = text.slice(Math.max(0, end - (2 * CONTEXT_CODE_POINTS + 1)), end);

  return Array.from(window).slice(-CONTEXT_CODE_POINTS).join("");
}

function contextAfter(text: string, from: number): string {
  const window = text.slice(from, from + 2 * CONTEXT_CODE_POINTS);

  return Array.from(window).slice(0, CONTEXT_CODE_POINTS).join("");
}

function commonRun(stored: ReadonlyArray<string>, seen: ReadonlyArray<string>): number {
  let shared = 0;

  while (shared < stored.length && stored[shared] === seen[shared]) shared += 1;

  return shared;
}

function sharedSuffix(stored: string, text: string, end: number): number {
  return commonRun(
    Array.from(stored).toReversed(),
    Array.from(contextBefore(text, end)).toReversed(),
  );
}

function sharedPrefix(stored: string, text: string, from: number): number {
  return commonRun(Array.from(stored), Array.from(contextAfter(text, from)));
}

function occurrences(text: string, exact: string): Array<number> {
  if (exact === "") return [];

  const starts: Array<number> = [];

  for (let at = text.indexOf(exact); at !== -1; at = text.indexOf(exact, at + 1)) starts.push(at);

  return starts;
}

export function anchorOnceIn(text: string, former: string, exact: string): Anchor {
  const [only, another] = occurrences(text, exact);

  if (only === undefined) return { status: "gone" };

  return another === undefined && occurrences(former, exact).length <= 1
    ? { status: "attached", start: codePointCount(text, only) }
    : { status: "ambiguous" };
}

function contextScore(text: string, selector: Readonly<Selector>, start: number): number {
  return (
    sharedSuffix(selector.prefix, text, start) +
    sharedPrefix(selector.suffix, text, start + selector.exact.length)
  );
}

export function anchorIn(text: string, selector: Readonly<PlacedSelector>): Anchor {
  const starts = occurrences(text, selector.exact);
  const [only] = starts;

  if (only === undefined) return { status: "gone" };

  if (starts.length === 1) return { status: "attached", start: codePointCount(text, only) };

  const scored = starts.map((start) => ({ start, score: contextScore(text, selector, start) }));
  const best = scored.reduce((most, { score }) => Math.max(most, score), 0);
  const top = scored.filter(({ score }) => score === best);
  const [first] = top;

  if (top.length === 1 && first !== undefined) {
    return { status: "attached", start: codePointCount(text, first.start) };
  }

  const stored = unitIndexAt(text, selector.hint);

  return top.some(({ start }) => start === stored)
    ? { status: "attached", start: selector.hint }
    : { status: "ambiguous" };
}

export function selectorHolds(text: string, selector: Readonly<Selector>, start: number): boolean {
  const from = unitIndexAt(text, start);

  if (from === null || !text.startsWith(selector.exact, from)) return false;

  const end = from + selector.exact.length;

  return (
    contextBefore(text, from) === selector.prefix && contextAfter(text, end) === selector.suffix
  );
}

export function selectorAt(text: string, start: number, length: number): PlacedSelector | null {
  const from = unitIndexAt(text, start);
  const end = unitIndexAt(text, start + length);

  if (from === null || end === null) return null;

  return {
    exact: text.slice(from, end),
    prefix: contextBefore(text, from),
    suffix: contextAfter(text, end),
    hint: start,
  };
}
