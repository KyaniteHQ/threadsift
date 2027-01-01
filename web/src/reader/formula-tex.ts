const TEX = /\\[a-z]|\^|_\{/iu;

const WORDS =
  /\p{L}{3}\p{Ll}|\p{Ll}\p{L}{3}|^\p{L}{2}[\p{L}\p{N}_]{2,}$|^\p{Lu}{4}|\p{L}{2}\s+[\p{L}\p{N}]|[\p{L}\p{N}]\s+\p{L}{2}/u;

const QUOTE_OR_PATH = /"|\s'|[^_][-+*/:&|]$/u;

const VALUE = /[\p{L}\p{N}]|^[<>=+−≤≥≈±×-]+$/u;

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

const OPERATOR = /[\\^_=+*/<>()\d-]|^\p{L}$/u;

const LINE_START = /(\r\n|\r|\n)[ \t]*(?:>[ \t]*)*/gu;

const WRITTEN = /\\([!-/:-@[-`{-~])|&(lt|gt|amp|quot|#\d{1,7}|#x[\da-f]{1,6});/giu;

const ONLY_MARKDOWN = new Set(["[", "]", "*"]);

const MARKS_AND_SPACES = /[*_~\s]/gu;

const CHARACTERS: ReadonlyMap<string, string> = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["quot", '"'],
]);

const LAST_CODE_POINT = 0x10_ff_ff;

function characterOf(name: string): string | undefined {
  if (!name.startsWith("#")) return CHARACTERS.get(name.toLowerCase());

  const code = /^#x/iu.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));

  return code === 0 || code > LAST_CODE_POINT ? undefined : String.fromCodePoint(code);
}

function unescaped(written: string, drop: (escaped: string) => boolean): string {
  return written
    .replaceAll(LINE_START, "$1")
    .replaceAll(WRITTEN, (all, escaped: string | undefined, name: string | undefined) => {
      if (escaped !== undefined) return drop(escaped) ? escaped : all;

      return characterOf(name ?? "") ?? all;
    });
}

const lettersOf = (text: string): string => text.replaceAll(MARKS_AND_SPACES, "");

export function texShownAs(shown: string, written: string): string | null {
  return lettersOf(shown) === lettersOf(unescaped(written, () => true))
    ? unescaped(written, (escaped) => ONLY_MARKDOWN.has(escaped)).trim()
    : null;
}

export function isMath(shown: string, tex: string, block: boolean): boolean {
  if (shown.startsWith("`")) return false;

  if (TEX.test(tex)) return true;

  if (!VALUE.test(shown) || WORDS.test(shown) || QUOTE_OR_PATH.test(shown)) return false;

  return !block || (LETTER_OR_DIGIT.test(shown) && OPERATOR.test(shown));
}
