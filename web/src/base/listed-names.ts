const NAMES = new Intl.ListFormat("en", { type: "conjunction" });

export function listedNames(names: ReadonlyArray<string>): string {
  return NAMES.format(names);
}
