const WORD = /(?:"[^"\n]*"|'[^'\n]*'|`[^`]*`|(?:\.\.\.)?(?:String\()?[A-Za-z_][\w.]*\)?)(?![\w(])/u
  .source;
const COMMAND = new RegExp(
  String.raw`(?:\b(?<callee>\w+)\(\s*\[?|(?<=(?:=|\breturn) )\[)\s*(?=(?:\.\.\.\w+\s*,\s*)?["'][\w@./=+-]+["'])(?<words>${WORD}(?:\s*,\s*\[?\s*${WORD})*)`,
  "gu",
);
const EACH_WORD = new RegExp(WORD, "gu");

function asWord(source: string): string {
  if (!/^["'`]/u.test(source)) return `$${source.match(/\w+/gu)?.at(-1) ?? ""}`;

  const text = source
    .slice(1, -1)
    .replaceAll(/\$\{[^}]*?(?<name>\w+)\)?\}/gu, (_all, name: string) => `$${name}`);

  return /\s/u.test(text) ? `"${text}"` : text;
}

export const asShell = (code: string): string =>
  code.replaceAll(COMMAND, (whole: string, callee: string | undefined, words: string) => {
    const line = Array.from(words.matchAll(EACH_WORD), ([word]) => asWord(word));

    return `${[callee ?? "", ...line].join(" ")} ${"\n".repeat(whole.split("\n").length - 1)}`;
  });
