import { blockBody } from "./oxlint/threadsift/shared/kept-comments.ts";

export interface Comment {
  readonly line: number;
  readonly body: string;
  readonly before: string;
  readonly sourceLine: string;
}

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function sourceLineAt(source: string, index: number): string {
  const start = source.lastIndexOf("\n", index - 1) + 1;
  const end = source.indexOf("\n", index);

  return source.slice(start, end === -1 ? source.length : end);
}

function delimitedComments(
  pattern: Readonly<RegExp>,
  masked: (source: string) => string = (source) => source,
): (source: string) => Array<Comment> {
  return (source) =>
    [...masked(source).matchAll(new RegExp(pattern.source, "gu"))].map((match) => ({
      line: lineAt(source, match.index),
      body: blockBody(source.slice(match.index + 2, match.index + match[0].length - 2)),
      before: source.slice(0, match.index),
      sourceLine: sourceLineAt(source, match.index),
    }));
}

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//u;

const HTML_COMMENT = /<!--[\s\S]*?-->/u;

function blanked(text: string): string {
  return text
    .split("\n")
    .map((line) => " ".repeat(line.length))
    .join("\n");
}

function hashStart(line: string, quote: string): { readonly at: number; readonly quote: string } {
  let open = quote;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? "";

    if (open === "") {
      if (character === "'" || character === '"') open = character;
      else if (character === "#" && (index === 0 || /\s/u.test(line[index - 1] ?? ""))) {
        return { at: index, quote: "" };
      }
    } else if (character === "\\" && open === '"') index += 1;
    else if (character === open) open = "";
  }

  return { at: -1, quote: open };
}

export function hashComments(source: string): Array<Comment> {
  const found: Array<Comment> = [];
  let offset = 0;

  for (const [index, line] of source.split("\n").entries()) {
    const lineOffset = offset;
    offset += line.length + 1;
    const { at } = hashStart(line, "");

    if (at !== -1) {
      found.push({
        line: index + 1,
        body: line.slice(at + 1).trim(),
        before: source.slice(0, lineOffset + at),
        sourceLine: line,
      });
    }
  }

  return found;
}

const NIX_STRING_ESCAPE = /^(?:'''|''\$|''\\)/u;

const NIX_COMMENT = /^(?:#[^\n]*|\/\*[\s\S]*?\*\/)/u;

function nixStringEnd(source: string, start: number): number {
  if (source.startsWith('"', start)) {
    for (let index = start + 1; index < source.length; index += 1) {
      if (source[index] === "\\") index += 1;
      else if (source[index] === '"') return index + 1;
    }

    return source.length;
  }

  for (let index = start + 2; index < source.length; index += 1) {
    if (NIX_STRING_ESCAPE.test(source.slice(index, index + 3))) index += 2;
    else if (source.startsWith("''", index)) return index + 2;
  }

  return source.length;
}

function outsideNixStrings(source: string): string {
  let masked = "";
  let index = 0;

  while (index < source.length) {
    const rest = source.slice(index);
    const comment = NIX_COMMENT.exec(rest)?.[0];

    if (comment !== undefined) {
      masked += comment;
      index += comment.length;
    } else if (rest.startsWith('"') || rest.startsWith("''")) {
      const end = nixStringEnd(source, index);
      masked += blanked(source.slice(index, end));
      index = end;
    } else {
      masked += source[index] ?? "";
      index += 1;
    }
  }

  return masked;
}

const nixBlockComments = delimitedComments(BLOCK_COMMENT, outsideNixStrings);

export function nixComments(source: string): Array<Comment> {
  return [...hashComments(outsideNixStrings(source)), ...nixBlockComments(source)];
}

const BLOCK_SCALAR = /^(\s*)(-\s+)?([^#\s][^#]*:\s+)?[|>](?:[+-]?(\d)|(\d)?[+-]?)\s*(?:#.*)?$/u;

interface Scalar {
  readonly parent: number;
  readonly content: number;
}

function scalarAfter(line: string): Scalar | null {
  const header = BLOCK_SCALAR.exec(line);
  if (header === null || (header[2] === undefined && header[3] === undefined)) return null;

  const indent = header[1]?.length ?? 0;
  const parent = header[3] === undefined ? indent : indent + (header[2]?.length ?? 0);
  const explicit = header[4] ?? header[5];

  return { parent, content: explicit === undefined ? -1 : parent + Number(explicit) };
}

function outsideYamlBlockScalars(source: string): string {
  let scalar: Scalar | null = null;

  return source
    .split("\n")
    .map((line) => {
      const indent = /^ */u.exec(line)?.[0].length ?? 0;

      if (scalar !== null && line.trim() === "") return blanked(line);

      if (scalar !== null && scalar.content === -1 && indent > scalar.parent) {
        scalar = { parent: scalar.parent, content: indent };
      }

      if (scalar !== null && scalar.content !== -1 && indent >= scalar.content) {
        return blanked(line);
      }

      scalar = scalarAfter(line);
      return line;
    })
    .join("\n");
}

export function yamlComments(source: string): Array<Comment> {
  return hashComments(outsideYamlBlockScalars(source)).map(({ line, body, before }) => ({
    line,
    body,
    before: source.slice(0, before.length),
    sourceLine: sourceLineAt(source, before.length),
  }));
}

function outsideSqlStrings(source: string): string {
  return source.replaceAll(/'(?:[^']|'')*'|"(?:[^"]|"")*"/gu, blanked);
}

const sqlBlockComments = delimitedComments(BLOCK_COMMENT, outsideSqlStrings);

export function sqlComments(source: string): Array<Comment> {
  const found: Array<Comment> = [];
  let offset = 0;

  for (const [index, line] of source.split("\n").entries()) {
    const lineOffset = offset;
    offset += line.length + 1;
    const at = outsideSqlStrings(line).indexOf("--");

    if (at !== -1) {
      found.push({
        line: index + 1,
        body: line.slice(at + 2).trim(),
        before: source.slice(0, lineOffset + at),
        sourceLine: line,
      });
    }
  }

  return [...found, ...sqlBlockComments(source)];
}

export function htmlComments(source: string): Array<Comment> {
  return [...source.matchAll(new RegExp(HTML_COMMENT.source, "gu"))].map((match) => ({
    line: lineAt(source, match.index),
    body: blockBody(match[0].slice(4, -3)),
    before: source.slice(0, match.index),
    sourceLine: sourceLineAt(source, match.index),
  }));
}

const CSS_COMMENT_OR_STRING =
  /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/gu;

const outsideCssStrings = (source: string): string =>
  source.replaceAll(CSS_COMMENT_OR_STRING, (match) =>
    match.startsWith("/*") ? match : blanked(match),
  );

export const cssComments = delimitedComments(BLOCK_COMMENT, outsideCssStrings);
