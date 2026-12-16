import { startsPair } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { HIGHLIGHT_EXACT_BYTES } from "../../../core/contract/highlight-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";

const CHUNK_UNITS = 125_000;
export const CHUNK_TRIGGER_BYTES = 500_000;
const WORD_RUN = /[\p{L}\p{N}][\p{L}\p{N}\p{M}\p{Default_Ignorable_Code_Point}]*/gu;

function lastSeparatorBefore(text: string): number {
  for (let at = CHUNK_UNITS; at > 0; at -= 1) {
    if (/\s/u.test(text.charAt(at))) return at;
  }

  return 0;
}

function limitCut(text: string): number {
  return startsPair(text, CHUNK_UNITS - 1) ? CHUNK_UNITS - 1 : CHUNK_UNITS;
}

function wordStartBefore(text: string): number {
  const window = text.slice(0, startsPair(text, CHUNK_UNITS) ? CHUNK_UNITS + 2 : CHUNK_UNITS + 1);
  const last = [...window.matchAll(WORD_RUN)].at(-1);

  return last === undefined || last.index + last[0].length < window.length
    ? limitCut(text)
    : last.index;
}

function chunked(text: string, cutAt: (rest: string) => number): ReadonlyArray<string> {
  if (utf8Length(text) <= CHUNK_TRIGGER_BYTES) {
    return text.trim() === "" ? [] : [text];
  }

  const chunks: Array<string> = [];
  let rest = text;

  while (rest.length > CHUNK_UNITS) {
    const at = cutAt(rest) || limitCut(rest);
    chunks.push(rest.slice(0, at));
    rest = rest.slice(at);
  }

  chunks.push(rest);

  return chunks.filter((chunk) => chunk.trim() !== "");
}

function chunkPostText(text: string): ReadonlyArray<string> {
  return chunked(text, lastSeparatorBefore);
}

function chunkWords(text: string): ReadonlyArray<string> {
  return chunked(text, wordStartBefore);
}

export function splitsInChunks(kind: SearchPartKind): boolean {
  return kind !== "highlight" && kind !== "note";
}

export function partChunks(kind: SearchPartKind, body: string): ReadonlyArray<string> {
  if (!splitsInChunks(kind)) return body.trim() === "" ? [] : [body];

  return kind === "post-text" || kind === "comment" ? chunkPostText(body) : chunkWords(body);
}

export function partFolded(kind: SearchPartKind, body: string): string {
  return !splitsInChunks(kind) && utf8Length(body) > HIGHLIGHT_EXACT_BYTES ? "" : searchText(body);
}
