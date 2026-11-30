import { escapedJson, splitLines } from "../contract/format.ts";

const INLINE_SPECIALS = /[\\`*_[\]<>&~|]/gu;

const BLOCK_MARKER = /^(\s{0,3})(#{1,6}(?=\s|$)|[>+-]|=(?==*\s*$))/u;

const LIST_NUMBER = /^(\s{0,3}\d+)([.)])/u;

export function yamlScalar(value: string | null): string {
  return escapedJson(value ?? "");
}

export function escapeInline(text: string): string {
  return text.replaceAll(INLINE_SPECIALS, "\\$&");
}

export function joinNoteParts(parts: readonly string[]): string {
  const joined: string[] = [];
  let previous = "";
  for (const part of parts) {
    if (part === "") continue;
    joined.push(part.startsWith("[") ? previous.replace(/!$/u, "&#33;") : previous);
    previous = part;
  }
  joined.push(previous);
  return joined.join("");
}

export function plainMarkdown(text: string): string {
  return splitLines(text)
    .map((line) =>
      escapeInline(line)
        .replaceAll(
          /%{2,}|={2,}|(?<![\p{L}\p{N}_])#(?=[\p{L}\p{N}_])|[$]{2,}|\$(?=[^\s$][^$]*?(?<=\S)\$(?!\d))/gu,
          (marks) => marks.replaceAll(/./gu, "\\$&"),
        )
        .replace(BLOCK_MARKER, "$1\\$2")
        .replace(LIST_NUMBER, "$1\\$2"),
    )
    .join("\n");
}
