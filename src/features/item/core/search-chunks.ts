import { startsPair } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";

const CHUNK_UNITS = 125_000;
const CHUNK_TRIGGER_BYTES = 500_000;
const OUTSIDE_WORDS = /[^\p{L}\p{N}\p{M}\p{Default_Ignorable_Code_Point}]/u;

function outsideWords(text: string, at: number): boolean {
  if (startsPair(text, at - 1)) return false;

  return OUTSIDE_WORDS.test(String.fromCodePoint(text.codePointAt(at) ?? 0));
}

function lastBoundaryBefore(text: string, limit: number): number {
  for (let at = limit; at > 0; at -= 1) {
    if (outsideWords(text, at)) return at;
  }

  return 0;
}

function hardCut(text: string): number {
  return startsPair(text, CHUNK_UNITS - 1) ? CHUNK_UNITS - 1 : CHUNK_UNITS;
}

export function chunkPostText(text: string): ReadonlyArray<string> {
  if (utf8Length(text) <= CHUNK_TRIGGER_BYTES) {
    return text.trim() === "" ? [] : [text];
  }

  const chunks: Array<string> = [];
  let rest = text;

  while (rest.length > CHUNK_UNITS) {
    const at = lastBoundaryBefore(rest, CHUNK_UNITS) || hardCut(rest);
    chunks.push(rest.slice(0, at));
    rest = rest.slice(at);
  }

  chunks.push(rest);

  return chunks.filter((chunk) => chunk.trim() !== "");
}
