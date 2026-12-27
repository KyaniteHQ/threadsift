import type { Source } from "./workflow-files.ts";

interface CommandRule {
  readonly files: RegExp;
  readonly found: (text: string) => ReadonlyArray<number>;
  readonly why: string;
}

const AUTOMATION = /^(?:\.github|\.claude|\.agents|tools)\/|^devenv\.nix$/u;
const CHECKOUT_SCRIPT = /^(?:\.claude|\.agents|tools)\/|^devenv\.nix$/u;
const SHARED_MACHINE = /^tools\/|^devenv\.nix$|\.config\.ts$/u;
const SHELL = /\.sh$/u;
const WORKER_CONFIG = /^tools\/|^cloudflare\.config\.ts$|^wrangler[\w.-]*\.jsonc?$/u;
const TOOL = /^tools\//u;
const INSTALLER = /^(?:\.github|\.claude|\.agents|tools)\/|^(?:devenv\.nix|Containerfile)$/u;

const PLACED_BUILD =
  /\bcf build\b|"build"\]|\b(?:cf|wrangler) deploy\b[^\n]*--dry-run|"--dry-run"\]/u;
const MIGRATION =
  /\bmigrations apply\b(?![^\n]*--local)|"migrations",\s*"apply"(?![^;]*"--local")/gu;
const HANDED_ON_PORT = /\bport\b[^\n]*\.close\(|\.close\([\s\S]{0,120}\breturn (?:\w+\.)?port\b/gu;
const HIDDEN_LOOKUP =
  /\bgit\b[^\n]* (?:clone|fetch|ls-remote|push) [^\n]*2> ?(?:&1|\/dev\/null)(?![^\n]*\|\| ?(?:\{|\w+=))/gu;
const HOLDS_LOCK = /\bawait lock\w*\(/u;
const TEMPORARY = /^[ \t]*(?:local )?(?<name>\w+)=["']?\$\(mktemp\b/gmu;
const FROM_STDIN = /^(?<name>\w+)=\$\(cat\)$/gmu;

const everyMatch =
  (pattern: RegExp) =>
  (text: string): ReadonlyArray<number> =>
    Array.from(text.matchAll(pattern), ({ index }) => index);

const without =
  (pattern: RegExp, excuse: RegExp) =>
  (text: string): ReadonlyArray<number> =>
    excuse.test(text) ? [] : everyMatch(pattern)(text);

function cleanupsOf(text: string): string {
  const traps = Array.from(text.matchAll(/\btrap (?<command>'[^']*'|"[^"]*"|\w+) .*\bEXIT\b/gu));

  return traps
    .map(({ groups }) => {
      const command = groups?.["command"] ?? "";

      if (!/^\w+$/u.test(command)) return command;

      const start = text.search(new RegExp(`^${command}\\(\\) \\{$`, "mu"));

      return start === -1 ? "" : text.slice(start, text.indexOf("\n}", start));
    })
    .join("\n");
}

function keptTemporaries(text: string): ReadonlyArray<number> {
  const cleanups = cleanupsOf(text);
  const told = text
    .split("\n")
    .filter((line) => /^\s*(?:echo|printf) /u.test(line))
    .join("\n");

  return Array.from(text.matchAll(TEMPORARY)).flatMap(({ index, groups }) => {
    const use = new RegExp(String.raw`\$\{?${groups?.["name"] ?? ""}\b`, "u");

    return use.test(cleanups) || use.test(told) ? [] : [index];
  });
}

function fixedPorts(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(/\bconst (?<name>\w*PORT\w*) = \d{4,5};/gu)).flatMap(
    ({ index, groups }) =>
      text.includes(`.listen(${groups?.["name"] ?? ""}`) || HOLDS_LOCK.test(text) ? [] : [index],
  );
}

function longArguments(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(FROM_STDIN)).flatMap(({ groups }) =>
    everyMatch(
      new RegExp(String.raw`^(?!\s*(?:printf|echo) ).* "\$${groups?.["name"] ?? ""}"`, "gmu"),
    )(text).filter((index) => !text.slice(index).split("\n", 1).join("").includes("<<<")),
  );
}

function earlyMigrations(text: string): ReadonlyArray<number> {
  return everyMatch(MIGRATION)(text).filter((index) => !PLACED_BUILD.test(text.slice(0, index)));
}

const RULES: ReadonlyArray<CommandRule> = [
  {
    files: SHARED_MACHINE,
    found: everyMatch(
      /(?:--tag |\bimage ?= ?"?|\blocalhost\/)(?:localhost\/)?[\w.-]+:[\w-]*\w\b(?![\w-]*\$)/gu,
    ),
    why: "every checkout on this machine shares this image name, so one build replaces the image another run is about to start; put a hash of the checkout folder into the tag",
  },
  {
    files: SHARED_MACHINE,
    found: fixedPorts,
    why: "every checkout on this machine shares this port, so a second run fails or reaches the first one; take port 0, or one from the environment of the checkout, or hold a lock on it for the run",
  },
  {
    files: TOOL,
    found: without(HANDED_ON_PORT, /\.own\(/u),
    why: "another process can take this port between the close and the start that uses its number; start the server on port 0 and read the port it reports",
  },
  {
    files: SHELL,
    found: everyMatch(HIDDEN_LOOKUP),
    why: "without its message and its exit code an unreachable remote looks like an answer; keep the code with || status=$?, or say with || { ...; } that the remote did not answer",
  },
  {
    files: WORKER_CONFIG,
    found: without(/\bworkers_?dev\b"?: true/giu, /\bpreview_?urls\b"?: false/iu),
    why: "every old version of this Worker answers at its own preview address with the live data; set previewUrls to false",
  },
  {
    files: WORKER_CONFIG,
    found: without(/\binvocation_?logs\b"?: true/giu, /\bredact_?query_?string\b"?: true/iu),
    why: "invocation logs keep the query string, which can hold a shared link; set redactQueryString to true",
  },
  {
    files: TOOL,
    found: everyMatch(/\bai: \{ binding: |\bbindings\.ai\(/gu),
    why: "Workers AI bills the owner by use, so no Worker that a tool deploys binds it; leave the binding out",
  },
  {
    files: AUTOMATION,
    found: everyMatch(/\bnpm_config_\w+(?==|:)/giu),
    why: "pnpm does not read npm_config_*; name the variable pnpm_config_*",
  },
  {
    files: AUTOMATION,
    found: everyMatch(
      /\bstatus\b[}"']*\s*(?:==|!=)\s*["']?(?:success|failure|cancelled|skipped|timed_out|action_required|neutral|stale)\b/gu,
    ),
    why: "the status of a run is only queued, in_progress, waiting or completed; how it ended, also action_required, is in its conclusion",
  },
  {
    files: INSTALLER,
    found: everyMatch(
      /\bnpm (?:install|i) (?:--global|-g)\b(?![^\n]*\.tgz\b)|\bnix (?:profile (?:add|install)|run|shell) [^\n]*github:(?![^\n]*narHash)|\bcurl\b[^\n]*\|\s*(?:sudo )?(?:ba)?sh\b|\b(?:pnpm dlx|pnpx|npx) /gu,
    ),
    why: "this installs or runs a download that nothing compares with a pinned hash; fetch the file, check it with sha512sum --check, then install that file, and give a flake its narHash",
  },
  {
    files: CHECKOUT_SCRIPT,
    found: without(/\bgit\b[^\n]* fetch [^\n]*--depth\b/gu, /is-shallow-repository/u),
    why: "a fetch with --depth turns a full clone into a shallow one; ask git rev-parse --is-shallow-repository first",
  },
  {
    files: SHELL,
    found: everyMatch(/=~\s+(?:[^\s$"'\\]|\\.)*\(/gu),
    why: "Bash 3.2 cannot parse a pattern with groups after =~; put the pattern into a variable",
  },
  {
    files: SHELL,
    found: keptTemporaries,
    why: "nothing removes this temporary file when a later command fails; remove it in a trap on EXIT",
  },
  {
    files: SHELL,
    found: longArguments,
    why: "one argument holds at most 128 KiB, and the text from stdin can be longer; pass it on with <<<",
  },
  {
    files: AUTOMATION,
    found: earlyMigrations,
    why: "this migrates a real database before the build, so a failed build leaves the running Worker on a schema it does not know; build first and deploy with --prebuilt",
  },
  {
    files: AUTOMATION,
    found: everyMatch(/\[\[? -[def] \S+ \]\]? \|\| [^\n]*\bbuild\b/gu),
    why: "this builds only when no earlier build is there, so it goes on with an old one after a change; always build",
  },
  {
    files: SHELL,
    found: without(/\bCOREPACK_ENABLE_NETWORK=0\b/gu, /\bCOREPACK_DEFAULT_TO_LATEST=0\b/u),
    why: "without COREPACK_DEFAULT_TO_LATEST=0 Corepack still asks the registry for the newest version, which fails with the network off",
  },
  {
    files: SHELL,
    found: without(
      /\b(?:agy|claude|codex exec|gemini|grok)\b[^\n]* -p\b|\bcodex exec\b/gu,
      /\bmktemp -d\b[\s\S]*\bls-files\b[\s\S]*\ncd "/u,
    ),
    why: "this lets an outside model read the working folder, with the owner's private files that git ignores; run it in a temporary copy of the files that git ls-files names",
  },
];

export function commandProblems(sources: ReadonlyArray<Source>): ReadonlyArray<string> {
  return sources.flatMap(({ path, text }) =>
    RULES.filter(({ files }) => files.test(path)).flatMap(({ found, why }) =>
      found(text).map((index) => {
        const line = text.slice(0, index).split("\n").length;

        return `${path}:${String(line)}: ${why}`;
      }),
    ),
  );
}
