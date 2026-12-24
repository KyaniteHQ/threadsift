import {
  cssComments,
  hashComments,
  htmlComments,
  nixComments,
  sqlComments,
  yamlComments,
} from "./comment-scanners.ts";
import type { Comment } from "./comment-scanners.ts";
import { readRepository, readText } from "./doc-lines.ts";
import {
  constraintWithUpstreamLink,
  licenceLine,
  onlyShebangBefore,
} from "./oxlint/threadsift/shared/kept-comments.ts";
import { shellComments } from "./shell-comments.ts";

interface Language {
  readonly matches: (path: string) => boolean;
  readonly comments: (source: string) => Array<Comment>;
  readonly directives: ReadonlyArray<Readonly<RegExp>>;
}

const IGNORED = ["design/prototype/", ".claude/", ".agents/"];

const CUSTOM_PROPERTY_CONTRACT = "design/system/tokens.css";

const PINNED_ACTION = /@[\da-f]{40}\s+#\s+v\d[\w.-]*$/u;

const LANGUAGES: ReadonlyArray<Language> = [
  {
    matches: (path) => path.endsWith(".css"),
    comments: cssComments,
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
    matches: (path) => /\.ya?ml$/u.test(path),
    comments: yamlComments,
    directives: [],
  },
  {
    matches: (path) => path.endsWith(".toml"),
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
    `${String(failures.length)} comments outside the kept kinds (kept: a directive a tool reads, an SPDX licence line, and one line that names an outside constraint and ends with its https:// link)`,
  );
  process.exitCode = 1;
}
