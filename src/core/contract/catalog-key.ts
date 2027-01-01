import { caseFold } from "./case-folding.ts";
import { collapsed } from "./format.ts";

const DOT_AFTER_I = /i\u0307+/gu;

export function catalogKey(name: string): string {
  return collapsed(caseFold(name.normalize("NFKC")).replaceAll(DOT_AFTER_I, "i").normalize("NFC"));
}

function lettersOf(name: string): string {
  return caseFold(name.normalize("NFC")).replaceAll(DOT_AFTER_I, "i").normalize("NFC");
}

export function differsInCapitals(name: string, other: string): boolean {
  return name.normalize("NFC") !== other.normalize("NFC") && lettersOf(name) === lettersOf(other);
}

export function hasTwoCapitalizations(names: ReadonlyArray<string>): boolean {
  const first = new Map<string, string>();

  return names.some((name) => {
    const letters = lettersOf(name);
    const known = first.get(letters);

    if (known === undefined) first.set(letters, name);

    return known !== undefined && differsInCapitals(known, name);
  });
}

export function spellingsOf(names: Iterable<string>): Map<string, string> {
  const spelled = new Map<string, string>();

  for (const name of names) {
    const key = catalogKey(name);

    if (!spelled.has(key)) spelled.set(key, name);
  }

  return spelled;
}
