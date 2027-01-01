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
  readonly depth: number;
  readonly inside: ReadonlyArray<TagElement>;
}

interface OpenTag {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly inside: Array<TagElement>;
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

const MAX_DEPTH = 3;

const MAX_OPEN = 50;

const ANY_TAG = /<(?:br|su[bp]|svg)\b/iu;

const TAG = /^<(?<close>\/?)(?<name>br|sub|sup|svg)(?=[\s/>])[^<>]*>$/iu;

const WHOLE_DRAWING = /^<svg(?=[\s/>])(?:[^<>]*\/>|[^]*<\/svg>)\s*$/iu;

const INNER_TAG = /<\/?[a-z][\w-]*(?=[\s/>])[^<>]*>/giu;

const LINK = /<a\s(?<attributes>[^<>]*)>(?<label>[^<>]*(?:<(?!\/?a[\s>])[^<>]*>[^<>]*)*)<\/a>/gu;

const WEB_ADDRESS = /(?:^|\s)href="(?<address>https?:[^"\s]*)"/u;

const DRAWING_NAME = /\saria-label="(?<name>[^"]*)"/u;

const DRAWING_CODE = /<(?<name>style|script)\b[^<>]*>[^<]*<\/\k<name>>/gu;

const MARKDOWN = /[[\]\\`]|&(?!#\d{1,7};)|<(?!\/?[a-z][\w-]*[\s/>])/iu;

const WORDS = /\p{L}{4}|\S\s\S/u;

const STANDS_ALONE = /^(?:[^\p{L}\p{N}]*|\[[^[\]]*\]|\([^()]*\))$/u;

const OPENS_TEXT = /(?:^|[\s"'([{«“‘])[*_~]*$/u;

const OPENS_BLOCK = /(?:^|\n)[\t >]*(?:\d{1,9}[).]|[*+-]|#{1,6})$/u;

const FLOW_PARENTS = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

const PHRASING = new Set([
  "break",
  "delete",
  "emphasis",
  "footnoteReference",
  "html",
  "image",
  "imageReference",
  "inlineCode",
  "link",
  "linkReference",
  "strong",
  "text",
]);

const WORD_JOINER = "\u2060";

const TAIL = 20;

function decoded(text: string): string {
  return text.replaceAll(/&#(\d{1,7});/gu, (reference, code: string) => {
    const point = Number(code);

    return point > 0 && point <= 0x10_ff_ff
      ? String.fromCodePoint(point).toWellFormed()
      : reference;
  });
}

function encoded(text: string): string {
  return text.replaceAll(/[&<>[\]\\`]/gu, (sign) => `&#${String(sign.codePointAt(0))};`);
}

function textOf(source: string): string {
  return decoded(source.replaceAll(INNER_TAG, "")).replaceAll(/\s+/gu, " ");
}

function closed(
  open: Array<OpenTag>,
  at: number,
  innerEnd: number,
  end: number,
): TagElement | null {
  const [tag, ...unclosed] = open.splice(at);

  if (tag === undefined || (tag.name !== "sub" && tag.name !== "sup" && tag.name !== "svg")) {
    return null;
  }

  const inside = [...tag.inside, ...unclosed.flatMap((other) => other.inside)];
  const depth = inside.reduce((deepest, element) => Math.max(deepest, element.depth), 0) + 1;

  return {
    name: tag.name,
    start: tag.start,
    innerStart: tag.end,
    innerEnd,
    end,
    depth,
    inside: depth > MAX_DEPTH ? [] : inside,
  };
}

function elementsIn(markdown: string): ReadonlyArray<TagElement> {
  const { nodes } = markdownTree(markdown);
  const elements: Array<TagElement> = [];

  const flow = new Set(
    nodes.flatMap(({ type, children = [] }) =>
      FLOW_PARENTS.has(type) ? children.filter((child) => child.type === "html") : [],
    ),
  );

  let open: Array<OpenTag> = [];

  const add = (element: TagElement) => {
    (open.at(-1)?.inside ?? elements).push(element);
  };

  const endBlock = () => {
    elements.push(...open.flatMap(({ inside }) => inside));
    open = [];
  };

  for (const node of nodes) {
    const { type, value = "", position } = node;

    if (!PHRASING.has(type) || flow.has(node)) endBlock();

    const start = position?.start.offset;
    const end = position?.end.offset;

    if (type !== "html" || start === undefined || end === undefined) continue;

    const tag = TAG.exec(value)?.groups;
    const name = tag?.["name"]?.toLowerCase();

    if (name === "br" || WHOLE_DRAWING.test(value)) {
      const whole = name === "br" ? "br" : "svg";

      add({ name: whole, start, innerStart: end, innerEnd: end, end, depth: 1, inside: [] });
    } else if (name !== undefined && tag?.["close"] === "") {
      if (open.length === MAX_OPEN) endBlock();
      open.push({ name, start, end, inside: [] });
    } else if (name !== undefined) {
      const at = open.findLastIndex((other) => other.name === name);
      const element = at === -1 ? null : closed(open, at, start, end);

      if (element !== null) add(element);
    }
  }

  endBlock();

  return elements;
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
        : `[${label}](<${destinationOf(address)}>)`,
    );
    from = index + link.length;
  }

  parts.push(shownText(textOf(inner.slice(from))));

  return joinNoteParts(parts);
}

function destinationOf(address: string): string {
  return decoded(address)
    .replaceAll(/[<>\s\\|]/gu, (sign) => encodeURIComponent(sign))
    .replaceAll(/&(?=#?[\da-z]+;)/giu, "&amp;");
}

function marked(text: string, shown: string, mark: string): string {
  return mark + (Array.from(text).length === 1 ? shown : `(${shown})`);
}

function drawingText(source: string): string {
  const parts = source
    .replaceAll(DRAWING_CODE, "")
    .split(INNER_TAG)
    .map((part) => collapsed(decoded(part)))
    .filter((part) => part !== "");

  const name = collapsed(decoded(DRAWING_NAME.exec(source)?.groups?.["name"] ?? ""));

  return [parts.join(" · "), name, DRAWING].find((text) => text !== "") ?? DRAWING;
}

function plainOf(markdown: string, element: TagElement): string {
  if (element.name === "br") return " ";

  if (element.name === "svg") return ` ${drawingText(markdown.slice(element.start, element.end))} `;

  const text = textOf(plainInner(markdown, element)).trim();

  if (WORDS.test(text)) return ` ${text} `;

  return STANDS_ALONE.test(text) ? text : marked(text, text, SCRIPTS[element.name].mark);
}

function plainInner(markdown: string, { innerStart, innerEnd, inside }: TagElement): string {
  let text = "";
  let from = innerStart;

  for (const element of inside) {
    text += markdown.slice(from, element.start) + encoded(plainOf(markdown, element));
    from = element.end;
  }

  return text + markdown.slice(from, innerEnd);
}

function scriptShown(markdown: string, element: TagElement, { letters, mark }: Script): Shown {
  const { innerStart, innerEnd, inside } = element;
  const inner = plainInner(markdown, element);
  const text = textOf(inner).trim();

  if (MARKDOWN.test(inner)) {
    return { text: written(markdown, innerStart, innerEnd, inside), isWords: WORDS.test(text) };
  }

  if (!WORDS.test(text) && Array.from(text).every((letter) => letters.has(letter))) {
    const raised = linked(inner, (part) =>
      Array.from(part, (letter) => letters.get(letter) ?? letter).join(""),
    );

    return { text: raised, isWords: false };
  }

  const shown = linked(inner, plainMarkdown);

  if (WORDS.test(text)) return { text: shown.trim(), isWords: true };

  return {
    text: STANDS_ALONE.test(text) ? shown : marked(text, shown, plainMarkdown(mark)),
    isWords: false,
  };
}

function shownOf(markdown: string, element: TagElement): Shown {
  switch (element.name) {
    case "br":
      return { text: "", isWords: true };
    case "svg":
      return {
        text: plainMarkdown(drawingText(markdown.slice(element.start, element.end))),
        isWords: true,
      };
    case "sub":
    case "sup":
      return scriptShown(markdown, element, SCRIPTS[element.name]);
    default: {
      const exhaustive: never = element.name;
      return exhaustive;
    }
  }
}

function jointOf(before: string, after: string): string {
  const opensLink = /(?<!\\)\]$/u.test(before) && /^[([:]/u.test(after);

  return opensLink || (before.endsWith("!") && after.startsWith("[")) ? WORD_JOINER : "";
}

function written(
  markdown: string,
  start: number,
  end: number,
  elements: ReadonlyArray<TagElement>,
): string {
  const parts: Array<string> = [];
  let from = start;
  let tail = "";

  const add = (part: string) => {
    parts.push(part);
    tail = (tail + part.slice(-TAIL)).slice(-TAIL);
  };

  for (const element of elements) {
    add(jointOf(tail, markdown.slice(from, from + 1)) + markdown.slice(from, element.start));

    const { text, isWords } = shownOf(markdown, element);
    const isBreak = element.name === "br";
    const space = OPENS_BLOCK.test(tail) ? "\u00A0" : " ";

    if (isWords && (isBreak || !OPENS_TEXT.test(tail))) add(space);

    add(jointOf(tail, text) + text);

    const next = markdown.slice(element.end, Math.min(element.end + 2, end));

    if (isWords && !isBreak && /^[\p{L}\p{N}]/u.test(next)) add(" ");

    from = element.end;
  }

  add(jointOf(tail, markdown.slice(from, from + 1)) + markdown.slice(from, end));

  return parts.join("");
}

export function withoutTags(markdown: string): string {
  return ANY_TAG.test(markdown)
    ? written(markdown, 0, markdown.length, elementsIn(markdown))
    : markdown;
}
