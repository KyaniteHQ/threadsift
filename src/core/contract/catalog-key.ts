import { caseFold } from "./case-folding.ts";
import { collapsed } from "./format.ts";

const DOT_AFTER_I = /i\u0307+/gu;

export function catalogKey(name: string): string {
  return collapsed(caseFold(name.normalize("NFKC")).replaceAll(DOT_AFTER_I, "i").normalize("NFC"));
}

export function spellingsOf(names: Iterable<string>): Map<string, string> {
  const spelled = new Map<string, string>();

  for (const name of names) {
    const key = catalogKey(name);

    if (!spelled.has(key)) spelled.set(key, name);
  }

  return spelled;
}
