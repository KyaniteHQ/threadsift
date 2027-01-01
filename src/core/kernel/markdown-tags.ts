import { collapsed } from "../contract/format.ts";
import { joinNoteParts, plainMarkdown } from "./markdown-escape.ts";
import { markdownTree } from "./markdown-images.ts";

type TagName = "br" | "sub" | "sup" | "svg";

interface TagElement {
  readonly name: TagName;
  readonly start: number;
  readonly innerStart: number;
  readonly innerEnd: number;
  readonly end: number;
}

interface Script {
  readonly letters: ReadonlyMap<string, string>;
  readonly mark: string;
}

interface Shown {
  readonly text: string;
  readonly isWords: boolean;
}

function lettersOf(plain: string, script: string): ReadonlyMap<string, string> {
  const shown = Array.from(script);

  return new Map(
    Array.from(plain, (letter, at) => [letter, shown[at] ?? letter] as const).concat(
      Array.from(",.–", (sign) => [sign, sign] as const),
    ),
  );
}

const SCRIPTS: Readonly<Record<"sub" | "sup", Script>> = {
  sup: {
    letters: lettersOf(
      "0123456789+-−=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW",
      "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ",
    ),
    mark: "^",
  },
  sub: {
    letters: lettersOf("0123456789+-−=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"),
    mark: "_",
  },
};

const DRAWING = "[Drawing]";

const ANY_TAG = /<(?:br|su[bp]|svg)\b/iu;

const TAG = /^<(?<close>\/?)(?<name>br|sub|sup|svg)(?=[\s/>])[^<>]*>$/iu;

const INNER_TAG = /<[^<>]*>/gu;

const LINK = /<a\s(?<attributes>[^<>]*)>(?<label>[^<>]*(?:<(?!\/?a[\s>])[^<>]*>[^<>]*)*)<\/a>/gu;

const WEB_ADDRESS = /(?:^|\s)href="(?<address>https?:[^"\s]*)"/u;

const DRAWING_NAME = /\saria-label="(?<name>[^"]*)"/u;

const DRAWING_CODE = /<(?<name>style|script)\b[^<>]*>[^<]*<\/\k<name>>/gu;

const MARKDOWN = /[[\]\\`]|&(?!#\d{1,7};)/u;

const LONG_WORD = /\p{L}{4}/u;

const STANDS_ALONE = /^(?:[^\p{L}\p{N}]*|\[[^[\]]*\]|\([^()]*\))$/u;

const OPENS_TEXT = /(?:^|[\s"'([{«“‘])[*_~]*$/u;

const TAIL = 20;

function decoded(text: string): string {
  return text.replaceAll(/&#(\d{1,7});/gu, (reference, code: string) => {
    const point = Number(code);

    return point > 0 && point <= 0x10_ff_ff
      ? String.fromCodePoint(point).toWellFormed()
      : reference;
  });
}

function textOf(source: string): string {
  return decoded(source.replaceAll(INNER_TAG, "")).replaceAll(/\s+/gu, " ");
}

function elementsIn(markdown: string): ReadonlyArray<TagElement> {
  const elements: Array<TagElement> = [];
  const open = new Map<string, Array<{ readonly start: number; readonly end: number }>>();

  for (const { type, value = "", position } of markdownTree(markdown).nodes) {
    const tag = type === "html" ? TAG.exec(value)?.groups : undefined;
    const start = position?.start.offset;
    const end = position?.end.offset;

    if (tag === undefined || start === undefined || end === undefined) continue;

    const name = tag["name"]?.toLowerCase();

    if (name === "br") elements.push({ name, start, innerStart: end, innerEnd: end, end });

    if (name !== "sub" && name !== "sup" && name !== "svg") continue;

    const waiting = open.get(name) ?? [];

    open.set(name, waiting);

    if (tag["close"] === "") {
      waiting.push({ start, end });
    } else {
      const from = waiting.pop();

      if (from !== undefined) {
        elements.push({ name, start: from.start, innerStart: from.end, innerEnd: start, end });
      }
    }
  }

  return elements.toSorted((one, other) => one.start - other.start);
}

function linked(inner: string, shownText: (text: string) => string): string {
  const parts: Array<string> = [];
  let from = 0;

  for (const { 0: link, index, groups } of inner.matchAll(LINK)) {
    const address = WEB_ADDRESS.exec(groups?.["attributes"] ?? "")?.groups?.["address"];
    const label = shownText(textOf(groups?.["label"] ?? ""));

    parts.push(
      shownText(textOf(inner.slice(from, index))),
      address === undefined || label.trim() === ""
        ? label
        : `[${label}](<${decoded(address).replaceAll(/[<>\s\\]/gu, (sign) => encodeURIComponent(sign))}>)`,
    );
    from = index + link.length;
  }

  parts.push(shownText(textOf(inner.slice(from))));

  return joinNoteParts(parts);
}

function scriptShown(inner: string, { letters, mark }: Script): Shown {
  if (MARKDOWN.test(inner)) return { text: inner, isWords: false };

  const text = textOf(inner).trim();

  if (!LONG_WORD.test(text) && Array.from(text).every((letter) => letters.has(letter))) {
    return {
      text: linked(inner, (part) =>
        Array.from(part, (letter) => letters.get(letter) ?? letter).join(""),
      ),
      isWords: false,
    };
  }

  const shown = linked(inner, plainMarkdown);

  if (STANDS_ALONE.test(text)) return { text: shown, isWords: false };

  if (LONG_WORD.test(text) || text.includes(" ")) return { text: shown, isWords: true };

  return {
    text: plainMarkdown(mark) + (Array.from(text).length === 1 ? shown : `(${shown})`),
    isWords: false,
  };
}

function drawingShown(source: string): Shown {
  const parts = source
    .replaceAll(DRAWING_CODE, "")
    .split(INNER_TAG)
    .map((part) => collapsed(decoded(part)))
    .filter((part) => part !== "");

  const name = collapsed(decoded(DRAWING_NAME.exec(source)?.groups?.["name"] ?? ""));
  const text = parts.length === 0 ? name : parts.join(" · ");

  return { text: plainMarkdown(text === "" ? DRAWING : text), isWords: true };
}

function shownOf(markdown: string, { name, start, innerStart, innerEnd, end }: TagElement): Shown {
  switch (name) {
    case "br":
      return { text: " ", isWords: false };
    case "svg":
      return drawingShown(markdown.slice(start, end));
    case "sub":
    case "sup":
      return scriptShown(markdown.slice(innerStart, innerEnd), SCRIPTS[name]);
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}

export function withoutTags(markdown: string): string {
  if (!ANY_TAG.test(markdown)) return markdown;

  const parts: Array<string> = [];
  let from = 0;

  for (const element of elementsIn(markdown)) {
    if (element.start < from) continue;

    const { text, isWords } = shownOf(markdown, element);

    parts.push(markdown.slice(from, element.start));

    const before = parts.slice(-2).join("").slice(-TAIL);
    const isApart = !isWords || OPENS_TEXT.test(before);

    parts.push(
      (isApart ? "" : " ") +
        text +
        (isWords && /^[\p{L}\p{N}]/u.test(markdown.slice(element.end, element.end + 2)) ? " " : ""),
    );
    from = element.end;
  }

  parts.push(markdown.slice(from));

  return joinNoteParts(parts);
}
