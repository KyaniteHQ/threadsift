import type { Comment } from "./comment-scanners.ts";

const HEREDOC = /^<<-?\s*(['"]?)([A-Za-z_]\w*)\1/u;

interface ShellLine {
  readonly commentAt: number;
  readonly heredoc: string;
  readonly contexts: ReadonlyArray<string>;
}

function startsHeredoc(line: string, index: number): boolean {
  return line.startsWith("<<", index) && line[index - 1] !== "<" && line[index + 2] !== "<";
}

const ARITHMETIC = "((";

function opensArithmetic(line: string, index: number): boolean {
  return line.startsWith(ARITHMETIC, index) && line.includes("))", index + ARITHMETIC.length);
}

function inArithmetic(
  line: string,
  index: number,
  contexts: ReadonlyArray<string>,
): { readonly index: number; readonly contexts: ReadonlyArray<string> } {
  const character = line[index] ?? "";
  const closesParen = character === ")" && contexts.at(-1) === "(";

  if (character === "'" || character === '"' || character === "(") {
    return { index, contexts: [...contexts, character] };
  }
  if (closesParen) return { index, contexts: contexts.slice(0, -1) };
  if (line.startsWith("))", index)) return { index: index + 1, contexts: contexts.slice(0, -1) };

  return { index, contexts };
}

function scannedShellLine(line: string, contextsBefore: ReadonlyArray<string>): ShellLine {
  let contexts = [...contextsBefore];
  let heredoc = "";

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? "";
    const context = contexts.at(-1) ?? "";

    if (context === "'") {
      if (character === "'") contexts.pop();
    } else if (character === "$" && opensArithmetic(line, index + 1)) {
      contexts.push(ARITHMETIC);
      index += 2;
    } else if (line.startsWith("$(", index)) {
      contexts.push("");
      index += 1;
    } else if (context === '"') {
      if (character === "\\") index += 1;
      else if (character === '"') contexts.pop();
    } else if (context === ARITHMETIC || context === "(") {
      const step = inArithmetic(line, index, contexts);
      ({ index } = step);
      contexts = [...step.contexts];
    } else if (opensArithmetic(line, index)) {
      contexts.push(ARITHMETIC);
      index += 1;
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
