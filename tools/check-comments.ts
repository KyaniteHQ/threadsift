import { readRepository, readText } from "./doc-lines.ts";
import {
  blockBody,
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

const HEREDOC = /^<<-?\s*(['"]?)([A-Za-z_]\w*)\1/u;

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
  return text.replaceAll(/[^\n]/gu, " ");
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

function heredocDelimiter(code: string, quote: string): string {
  let open = quote;

  for (let index = 0; index < code.length; index += 1) {
    const character = code[index] ?? "";

    if (open !== "") {
      if (character === "\\" && open === '"') index += 1;
      else if (character === open) open = "";
    } else if (character === "'" || character === '"') open = character;
    else if (code.startsWith("<<", index) && code[index - 1] !== "<" && code[index + 2] !== "<") {
      return HEREDOC.exec(code.slice(index))?.[2] ?? "";
    }
  }

  return "";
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

    const quoteBefore = quote;
    const start = hashStart(line, quote);
    quote = start.quote;
    const code = start.at === -1 ? line : line.slice(0, start.at);
    heredoc = heredocDelimiter(code, quoteBefore);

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

function hashComments(source: string): Array<Comment> {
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

function togglesNixString(line: string): boolean {
  return (line.replaceAll(NIX_STRING_ESCAPE, "").match(/''/gu)?.length ?? 0) % 2 === 1;
}

function outsideNixStrings(source: string): string {
  let inString = false;

  return source
    .split("\n")
    .map((line) => {
      const shown = inString ? blanked(line) : line;
      inString = inString !== togglesNixString(line);
      return shown;
    })
    .join("\n")
    .replaceAll(/"(?:[^"\\]|\\.)*"/gu, blanked);
}

const nixBlockComments = delimitedComments(BLOCK_COMMENT, outsideNixStrings);

function nixComments(source: string): Array<Comment> {
  return [...hashComments(outsideNixStrings(source)), ...nixBlockComments(source)];
}

function outsideSqlStrings(source: string): string {
  return source.replaceAll(/'(?:[^']|'')*'|"(?:[^"]|"")*"/gu, blanked);
}

const sqlBlockComments = delimitedComments(BLOCK_COMMENT, outsideSqlStrings);

function sqlComments(source: string): Array<Comment> {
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

function htmlComments(source: string): Array<Comment> {
  return [...source.matchAll(new RegExp(HTML_COMMENT.source, "gu"))].map((match) => ({
    line: lineAt(source, match.index),
    body: blockBody(match[0].slice(4, -3)),
    before: source.slice(0, match.index),
    sourceLine: sourceLineAt(source, match.index),
  }));
}

const LANGUAGES: ReadonlyArray<Language> = [
  {
    matches: (path) => path.endsWith(".css"),
    comments: delimitedComments(BLOCK_COMMENT),
    directives: [],
  },
  {
    matches: (path) => path.endsWith(".html"),
    comments: htmlComments,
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
    comments: hashComments,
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
