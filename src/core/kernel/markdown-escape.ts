import { escapedJson, splitLines } from "../contract/format.ts";

const INLINE_SPECIALS = /[\\`*_[\]<>&~|]/gu;

const BLOCK_MARKER = /^(\s{0,3})(#{1,6}(?=\s|$)|[>+-]|=(?==*\s*$))/u;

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
  return text.replace(/!$/u, "&#33;").replace(/\[$/u, "&#91;");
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
