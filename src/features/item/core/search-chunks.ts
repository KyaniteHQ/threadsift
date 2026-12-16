import { startsPair } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { HIGHLIGHT_EXACT_BYTES } from "../../../core/contract/highlight-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";

const CHUNK_UNITS = 125_000;
export const CHUNK_TRIGGER_BYTES = 500_000;
const WORD_RUN =
  /(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}][\p{L}\p{N}\p{M}\p{Default_Ignorable_Code_Point}]*/gu;
const WORD_REST = /^[\p{L}\p{N}\p{M}\p{Default_Ignorable_Code_Point}]*/u;
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;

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

function searchableWord(text: string) {
  const word = WORD_REST.exec(text)?.[0] ?? "";
  const kept = word.replaceAll(IGNORABLE, "");

  return { kept: kept.slice(0, limitCut(kept)), length: word.length };
}

function chunked(text: string): ReadonlyArray<string> {
  if (utf8Length(text) <= CHUNK_TRIGGER_BYTES) {
    return text.trim() === "" ? [] : [text];
  }

  const chunks: Array<string> = [];
  let rest = text;

  while (rest.length > CHUNK_UNITS) {
    const at = wordStartBefore(rest);

    if (at > 0) {
      chunks.push(rest.slice(0, at));
      rest = rest.slice(at);
    } else {
      const { kept, length } = searchableWord(rest);
      chunks.push(kept);
      rest = rest.slice(length);
    }
  }

  chunks.push(rest);

  return chunks.filter((chunk) => chunk.trim() !== "");
}

export function splitsInChunks(kind: SearchPartKind): boolean {
  return kind !== "highlight" && kind !== "note";
}

export function partChunks(kind: SearchPartKind, body: string): ReadonlyArray<string> {
  if (!splitsInChunks(kind)) return body.trim() === "" ? [] : [body];

  return chunked(body);
}

export function partFolded(kind: SearchPartKind, body: string): string {
  return !splitsInChunks(kind) && utf8Length(body) > HIGHLIGHT_EXACT_BYTES ? "" : searchText(body);
}
