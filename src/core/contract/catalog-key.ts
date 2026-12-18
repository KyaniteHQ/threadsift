import { caseFold } from "./case-folding.ts";
import { collapsed } from "./format.ts";

const DOT_AFTER_I = /i\u0307+/gu;

export function catalogKey(name: string): string {
  return collapsed(caseFold(name.normalize("NFKC")).replaceAll(DOT_AFTER_I, "i").normalize("NFC"));
}

export function renamedTags(
  names: ReadonlyArray<string>,
  rename: (key: string) => string | undefined,
): ReadonlyArray<string> {
  const kept = new Map<string, string>();

  for (const name of names) {
    const renamed = rename(catalogKey(name)) ?? name;
    const key = catalogKey(renamed);

    if (!kept.has(key)) kept.set(key, renamed);
  }

  return [...kept.values()];
}
