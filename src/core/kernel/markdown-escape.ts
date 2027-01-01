import { escapedJson, splitLines } from "../contract/format.ts";

const INLINE_SPECIALS = /[\\`*_[\]<>&~|]/gu;

const BLOCK_MARKER = /^(\s{0,3})(#{1,6}(?=\s|$)|[>+-]|=(?==*\s*$))/u;

const ADDRESS =
  /(?<![\p{L}\p{N}])[Hh][Tt]{2}[Pp][Ss]?:\/\/(?<!@[\p{L}\p{N}._\\-]*:\/\/)[\p{L}\p{N}][\p{L}\p{N}.-]*(?![\p{L}\p{N}.-]|\\_)(?:\\(?!\](?:\(|\\\[))\S|[^\s\\&])*/gu;

const AROUND_ADDRESS = /^(?:[!"'),.:;?«»‘’“”‹›]|\\[*>\]_`|~])$/u;

const ENTITY_AFTER_ADDRESS: Readonly<Partial<Record<string, string>>> = {
  "*": "&ast;",
  ">": "&gt;",
  "]": "&rsqb;",
  _: "&lowbar;",
  "|": "&verbar;",
  "`": "&grave;",
  "«": "&laquo;",
  "»": "&raquo;",
  "‘": "&lsquo;",
  "’": "&rsquo;",
  "“": "&ldquo;",
  "”": "&rdquo;",
  "‹": "&lsaquo;",
  "›": "&rsaquo;",
};

const LIST_NUMBER = /^(\s{0,3}\d+)([.)])/u;

export function yamlScalar(value: string | null): string {
  return escapedJson(value ?? "");
}

export function escapeInline(text: string): string {
  return text.replaceAll(INLINE_SPECIALS, String.raw`\$&`);
}

const INDENT_RUN = /^(?:[\t >]|[-+*](?=[\t ])|\d{1,9}[.)](?=[\t ]))+/u;

const LINE_BREAK = /(\r\n|\r|\n)/u;

type LiteralLines = Readonly<ReadonlyMap<number, string>>;

function spaced(run: string): string {
  let column = 0;
  let out = "";
  for (const char of run) {
    if (char === "\t") {
      const width = 4 - (column % 4);
      out += " ".repeat(width);
      column += width;
    } else {
      out += char;
      column += 1;
    }
  }
  return out;
}

function spacedLine(line: string, literal: string | undefined): string {
  const cut =
    literal !== undefined && literal !== "" && line.endsWith(literal)
      ? line.length - literal.length
      : line.length;

  return line.slice(0, cut).replace(INDENT_RUN, spaced) + line.slice(cut);
}

export function spacedIndents(text: string, literal: LiteralLines): string {
  return text
    .split(LINE_BREAK)
    .map((piece, at) => (at % 2 === 1 ? piece : spacedLine(piece, literal.get(at / 2 + 1))))
    .join("");
}

function withoutOpening(text: string): string {
  return text.replace(/[![]$/u, "$&\u2060");
}

export function joinNoteParts(parts: ReadonlyArray<string>): string {
  const joined: Array<string> = [];
  let previous = "";
  for (const part of parts) {
    if (part === "") continue;
    joined.push(part.startsWith("[") ? withoutOpening(previous) : previous);
    previous = part;
  }
  joined.push(previous);
  return joined.join("");
}

function closingBrackets(characters: ReadonlyArray<string>): ReadonlySet<number> {
  const closing = new Set<number>();
  let open = 0;

  for (const [at, character] of characters.entries()) {
    if (character === String.raw`\[`) open += 1;
    if (character !== String.raw`\]` || open === 0) continue;

    open -= 1;
    closing.add(at);
  }

  return closing;
}

function percentEncoded(character: string): string {
  return `%${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()}`;
}

function plainAddress(address: string, opened: ReadonlySet<string | undefined>): string {
  const characters = Array.from(
    address.replaceAll(/\\&(?!(?:\\?#)?[\dA-Za-z]+;)/gu, "&").matchAll(/\\?./gu),
    ([character]) => character,
  );
  const closing = closingBrackets(characters);
  const last = characters.findLastIndex(
    (character, at) => !AROUND_ADDRESS.test(character) || closing.has(at),
  );

  return characters
    .map((character, at) => {
      const plain = character.replace(/^\\/u, "");

      if (at > last) {
        return /^[_~]$/u.test(plain) && !opened.has(plain)
          ? percentEncoded(plain)
          : (ENTITY_AFTER_ADDRESS[plain] ?? character);
      }
      if (/^\\[#*_~]$/u.test(character)) return plain;
      if (character === String.raw`\=`) {
        return characters[at - 1] === character ? percentEncoded(plain) : plain;
      }

      const encodes = /^\\[$[|]$/u.test(character) || closing.has(at);

      return encodes && characters[at - 1]?.endsWith("%") !== true
        ? percentEncoded(plain)
        : character;
    })
    .join("");
}

export function plainMarkdown(text: string): string {
  return splitLines(text)
    .map((line) =>
      escapeInline(line)
        .replaceAll(String.raw`\<`, "&lt;")
        .replaceAll(
          /%{2,}|={2,}|(?<![\p{L}\p{N}_])#(?=[\p{L}\p{N}_])|[$]{2,}|\$(?=[^\s$][^$]*?(?<=\S)\$(?!\d))/gu,
          (marks) => marks.replaceAll(/./gu, String.raw`\$&`),
        )
        .replace(BLOCK_MARKER, String.raw`$1\$2`)
        .replace(LIST_NUMBER, String.raw`$1\$2`),
    )
    .join("\n");
}

export function plainMarkdownWithAddresses(text: string): string {
  return splitLines(plainMarkdown(text))
    .map((line) => {
      const opened = new Set(
        Array.from(line.matchAll(/(?<![\p{L}\p{N}/*_~])\\([_~])/gu), ([, mark]) => mark),
      );

      return line.replaceAll(ADDRESS, (address) => plainAddress(address, opened));
    })
    .join("\n");
}
