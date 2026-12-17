import { readRepository, readText } from "./doc-lines.ts";
import {
  constraintWithUpstreamLink,
  licenceLine,
  onlyShebangBefore,
} from "./oxlint/threadsift/shared/kept-comments.ts";

interface Comment {
  readonly line: number;
  readonly body: string;
  readonly before: string;
  readonly sourceLine: string;
}

interface Language {
  readonly matches: (path: string) => boolean;
  readonly comments: (source: string) => Array<Comment>;
  readonly directives: ReadonlyArray<Readonly<RegExp>>;
}

const IGNORED = ["design/prototype/", ".claude/", ".agents/"];

const CUSTOM_PROPERTY_CONTRACT = "design/system/tokens.css";

const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1/u;

const NIX_STRING_ESCAPE = /'''|''\$|''\\./gu;

const PINNED_ACTION = /@[\da-f]{40}\s+#\s+v\d[\w.-]*$/u;

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function sourceLineAt(source: string, index: number): string {
  const start = source.lastIndexOf("\n", index - 1) + 1;
  const end = source.indexOf("\n", index);

  return source.slice(start, end === -1 ? source.length : end);
}

function bodyOf(inner: string): string {
  return inner
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
}

function delimitedComments(pattern: Readonly<RegExp>): (source: string) => Array<Comment> {
  return (source) =>
    [...source.matchAll(new RegExp(pattern.source, "gu"))].map((match) => ({
      line: lineAt(source, match.index),
      body: bodyOf(match[1] ?? ""),
      before: source.slice(0, match.index),
      sourceLine: sourceLineAt(source, match.index),
    }));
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

function shellComments(source: string): Array<Comment> {
  const lines = source.split("\n");
  const found: Array<Comment> = [];
  let heredoc = "";
  let quote = "";
  let offset = 0;

  for (const [index, line] of lines.entries()) {
    const lineOffset = offset;
    offset += line.length + 1;

    if (heredoc !== "") {
      if (line.trim() === heredoc) heredoc = "";
      continue;
    }

    if (index === 0 && line.startsWith("#!")) continue;

    const start = hashStart(line, quote);
    quote = start.quote;
    const code = start.at === -1 ? line : line.slice(0, start.at);
    heredoc = HEREDOC.exec(code)?.[2] ?? "";

    if (start.at !== -1) {
      found.push({
        line: index + 1,
        body: line.slice(start.at + 1).trim(),
        before: source.slice(0, lineOffset + start.at),
        sourceLine: line,
      });
    }
  }

  return found;
}

function unquotedHashComments(source: string): Array<Comment> {
  const found: Array<Comment> = [];
  let offset = 0;

  for (const [index, line] of source.split("\n").entries()) {
    const lineOffset = offset;
    offset += line.length + 1;
    const whole = /^\s*#/u.exec(line);
    const trailing = /["']/u.test(line) ? null : /\s#(?:\s|$)/u.exec(line);
    const at = whole === null ? (trailing === null ? -1 : trailing.index + 1) : whole[0].length - 1;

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

function togglesNixString(line: string): boolean {
  return (line.replaceAll(NIX_STRING_ESCAPE, "").match(/''/gu)?.length ?? 0) % 2 === 1;
}

function nixComments(source: string): Array<Comment> {
  let inString = false;
  const outside = source
    .split("\n")
    .map((line) => {
      const shown = inString ? "" : line;
      inString = inString !== togglesNixString(line);
      return shown;
    })
    .join("\n");

  return unquotedHashComments(outside);
}

function sqlComments(source: string): Array<Comment> {
  const found: Array<Comment> = [];
  let offset = 0;

  for (const [index, line] of source.split("\n").entries()) {
    const lineOffset = offset;
    offset += line.length + 1;
    const at = line
      .replaceAll(/'(?:[^']|'')*'/gu, (quoted) => " ".repeat(quoted.length))
      .indexOf("--");

    if (at !== -1) {
      found.push({
        line: index + 1,
        body: line.slice(at + 2).trim(),
        before: source.slice(0, lineOffset + at),
        sourceLine: line,
      });
    }
  }

  return found;
}

const LANGUAGES: ReadonlyArray<Language> = [
  {
    matches: (path) => path.endsWith(".css"),
    comments: delimitedComments(/\/\*([\s\S]*?)\*\//u),
    directives: [],
  },
  {
    matches: (path) => path.endsWith(".html"),
    comments: delimitedComments(/<!--([\s\S]*?)-->/u),
    directives: [],
  },
  {
    matches: (path) => path.endsWith(".sh") || path.startsWith("tools/git-hooks/"),
    comments: shellComments,
    directives: [/^shellcheck\s+\S/u],
  },
  {
    matches: (path) => path.endsWith("Containerfile"),
    comments: shellComments,
    directives: [/^(?:syntax|escape|check)=\S/u],
  },
  {
    matches: (path) => path.endsWith(".nix"),
    comments: nixComments,
    directives: [],
  },
  {
    matches: (path) => /\.(?:ya?ml|toml)$/u.test(path),
    comments: unquotedHashComments,
    directives: [],
  },
  {
    matches: (path) => path.endsWith(".sql"),
    comments: sqlComments,
    directives: [/^> statement-breakpoint$/u],
  },
];

function isKept(
  language: Readonly<Language>,
  path: string,
  comment: Readonly<Comment>,
  first: boolean,
): boolean {
  return (
    (path === CUSTOM_PROPERTY_CONTRACT && first) ||
    (licenceLine.test(comment.body) && onlyShebangBefore.test(comment.before)) ||
    (!comment.body.includes("\n") && constraintWithUpstreamLink.test(comment.body)) ||
    PINNED_ACTION.test(comment.sourceLine) ||
    language.directives.some((directive: Readonly<RegExp>) => directive.test(comment.body))
  );
}

const failures: Array<string> = [];

for (const path of [...readRepository().tracked].toSorted()) {
  const language = LANGUAGES.find((candidate) => candidate.matches(path));

  if (language === undefined || IGNORED.some((ignored) => path.startsWith(ignored))) continue;

  for (const [index, comment] of language.comments(readText(path)).entries()) {
    if (!isKept(language, path, comment, index === 0)) {
      failures.push(`${path}:${String(comment.line)}: ${comment.body.split("\n")[0] ?? ""}`);
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  console.error(
    `${String(failures.length)} comments outside the kept kinds (docs/agents/changing-code.md, No comments)`,
  );
  process.exitCode = 1;
}
