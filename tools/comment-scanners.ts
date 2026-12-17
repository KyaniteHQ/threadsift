import { blockBody } from "./oxlint/threadsift/shared/kept-comments.ts";

export interface Comment {
  readonly line: number;
  readonly body: string;
  readonly before: string;
  readonly sourceLine: string;
}

const HEREDOC = /^<<-?\s*(['"]?)([A-Za-z_]\w*)\1/u;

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

interface ShellLine {
  readonly commentAt: number;
  readonly heredoc: string;
  readonly contexts: ReadonlyArray<string>;
}

function startsHeredoc(line: string, index: number): boolean {
  return line.startsWith("<<", index) && line[index - 1] !== "<" && line[index + 2] !== "<";
}

function scannedShellLine(line: string, contextsBefore: ReadonlyArray<string>): ShellLine {
  const contexts = [...contextsBefore];
  let heredoc = "";

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? "";
    const context = contexts.at(-1) ?? "";

    if (context === "'") {
      if (character === "'") contexts.pop();
    } else if (line.startsWith("$(", index)) {
      contexts.push("");
      index += 1;
    } else if (context === '"') {
      if (character === "\\") index += 1;
      else if (character === '"') contexts.pop();
    } else if (character === "'" || character === '"') contexts.push(character);
    else if (character === ")" && contexts.length > 1) contexts.pop();
    else if (character === "#" && (index === 0 || /\s/u.test(line[index - 1] ?? ""))) {
      return { commentAt: index, heredoc, contexts };
    } else if (heredoc === "" && startsHeredoc(line, index)) {
      heredoc = HEREDOC.exec(line.slice(index))?.[2] ?? "";
    }
  }

  return { commentAt: -1, heredoc, contexts };
}

export function shellComments(source: string): Array<Comment> {
  const lines = source.split("\n");
  const found: Array<Comment> = [];
  let heredoc = "";
  let contexts: ReadonlyArray<string> = [""];
  let offset = 0;

  for (const [index, line] of lines.entries()) {
    const lineOffset = offset;
    offset += line.length + 1;

    if (heredoc !== "") {
      if (line.trim() === heredoc) heredoc = "";
      continue;
    }

    if (index === 0 && line.startsWith("#!")) continue;

    const scanned = scannedShellLine(line, contexts);
    ({ contexts, heredoc } = scanned);

    if (scanned.commentAt !== -1) {
      found.push({
        line: index + 1,
        body: line.slice(scanned.commentAt + 1).trim(),
        before: source.slice(0, lineOffset + scanned.commentAt),
        sourceLine: line,
      });
    }
  }

  return found;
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

const BLOCK_SCALAR = /^(\s*)(?:-\s+|[^#\s][^#]*:\s+)[|>][+-]?\d?\s*(?:#.*)?$/u;

function outsideYamlBlockScalars(source: string): string {
  let scalarIndent = -1;

  return source
    .split("\n")
    .map((line) => {
      const indent = line.length - line.trimStart().length;

      if (scalarIndent !== -1 && (line.trim() === "" || indent > scalarIndent)) {
        return blanked(line);
      }

      scalarIndent = BLOCK_SCALAR.exec(line)?.[1]?.length ?? -1;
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

export const cssComments = delimitedComments(BLOCK_COMMENT);
