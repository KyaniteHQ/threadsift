import { caseFold } from "./case-folding.ts";
import { collapsed } from "./format.ts";

const DOT_AFTER_I = /i\u0307+/gu;

export function catalogKey(name: string): string {
  return collapsed(caseFold(name.normalize("NFKC")).replaceAll(DOT_AFTER_I, "i").normalize("NFC"));
}

export function spellingsOf(names: Iterable<string>): Map<string, string> {
  return new Map(Array.from(names, (name) => [catalogKey(name), name]));
}
