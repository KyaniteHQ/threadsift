import { catalogKey } from "../../../src/core/contract/catalog-key.ts";

export const HUES = 8;
const HASH_FACTOR = 31;

export function tagHue(name: string): number {
  let hash = 0;

  for (const char of catalogKey(name)) {
    hash = (Math.imul(hash, HASH_FACTOR) + (char.codePointAt(0) ?? 0)) >>> 0;
  }

  return hash % HUES;
}
