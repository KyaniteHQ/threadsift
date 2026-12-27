import type { Source } from "./workflow-files.ts";

interface CommandRule {
  readonly files: RegExp;
  readonly found: (text: string) => ReadonlyArray<number>;
  readonly why: string;
}

const AUTOMATION = /^(?:\.github|\.claude|\.agents|tools)\/|^devenv\.nix$|(?:^|\/)package\.json$/u;
const CHECKOUT_SCRIPT = /^(?:\.claude|\.agents|tools)\/|^devenv\.nix$/u;
const SHARED_MACHINE = /^tools\/|^devenv\.nix$|\.config\.ts$/u;
const SHELL = /\.sh$|^\.agents\/\w+$|^tools\/git-hooks\//u;
const ANY_BASH = /^(?!tools\/git-hooks\/).*(?:\.sh$|^\.agents\/\w+$)/u;
const SHELL_OR_JOB = /\.sh$|^\.agents\/\w+$|^tools\/git-hooks\/|^\.github\/|^devenv\.nix$/u;
const WORKER_CONFIG = /^tools\/|^cloudflare\.config\.ts$|^wrangler[\w.-]*\.jsonc?$/u;
const TOOL = /^tools\//u;
const INSTALLER = new RegExp(`${AUTOMATION.source}|^Containerfile$`, "u");

const PLACED_BUILD =
  /\bcf build\b|"build"\]|\brun build\b|\b(?:cf|wrangler) deploy\b[^\n]*--dry-run|"--dry-run"\]/u;
const MIGRATION =
  /\bmigrations apply\b(?![^\n]*--local)|"migrations",\s*"apply"(?![^;]*"--local")/gu;
const SHARED_IMAGE =
  /(?:--tag[ =]|\bimage ?= ?"?|\blocalhost\/)["']?(?:localhost\/)?[\w.-]+:[\w-]*\w\b(?![\w-]*\$)|\b(?:docker|podman) [^\n]*(?: -t | --name[ =])["']?[\w./-]+(?::[\w.-]+)?(?![\w./:-]*\$)(?=["'\s])|"(?:--name|--tag|-t)",\s*"[^"]+"/gu;
const FIXED_PORT =
  /\b(?:const|let) (?<name>\w*port\w*) = \d[\d_]{3,5};|\bport: \d{4,5}\b|^\s*(?:export |local )?\w*PORT=["']?\d{4,5}\b|--port[ =]["']?\d{4,5}\b|"--port",\s*"\d+"|\b(?:docker|podman) [^\n]* -p \d{4,5}:|\bhttp\.server \d{4,5}\b/gimu;
const HANDED_ON_PORT =
  /\bport\b[^\n]*\.close\(|\.close\([\s\S]{0,120}\breturn (?:\w+\.)?port\b|\.address\(\)(?:(?!\n\})[\s\S]){0,400}?\.close\((?:(?!\n\})[\s\S]){0,400}?\bport\b|\bgetsockname\(\)|\b(?<held>\w+) = [^\n]*\.address\(\)(?:(?!\n\})[\s\S]){0,400}?\.close\((?:(?!\n\})[\s\S]){0,400}?\b\k<held>\b/gu;
const HIDDEN_LOOKUP =
  /\b(?:git\b[^\n]* (?:clone|fetch|ls-remote|push)|gh (?:api|pr view|release view|run view)|skopeo inspect|imagetools inspect) [^\n]*(?:2> ?(?:&1|\/dev\/null)|&> ?\/dev\/null)(?![^\n]*\|\| ?(?:\{|\w+=))/gu;
const HOLDS_LOCK = /\bawait lock\w*\(/u;
const TEMPORARY =
  /^[ \t]*(?:(?:declare|export|local|readonly)(?: -\w+)? )?(?<name>\w+)=["']?(?:\$\(|`)mktemp\b/gmu;
const FROM_STDIN =
  /^[ \t]*(?:(?:local|readonly) )?(?<name>\w+)=["']?\$\((?:cat|cat -|< ?\/dev\/stdin)\)["']?$/gmu;
const DOWNLOAD =
  /\b(?:curl|wget)\b(?![^\n]*\|)[^\n]*(?:\/releases\/download\/|\.(?:deb|sh|tar|tar\.\w+|tgz|zip)\b)/gu;
const CHECKS_HASH = /\b(?:sha(?:256|512)sum|shasum)\b[^\n]*(?:-c\b|--check\b)|\bintegrity\b/u;

const everyMatch =
  (pattern: RegExp) =>
  (text: string): ReadonlyArray<number> =>
    Array.from(text.matchAll(pattern), ({ index }) => index);

const without =
  (pattern: RegExp, excuse: RegExp) =>
  (text: string): ReadonlyArray<number> =>
    excuse.test(text) ? [] : everyMatch(pattern)(text);

const beforeAnother =
  (pattern: RegExp, needed: RegExp) =>
  (text: string): ReadonlyArray<number> => {
    const found = everyMatch(pattern)(text);

    return found.slice(everyMatch(needed)(text).length);
  };

function bodyOf(text: string, name: string): string {
  const start = text.search(new RegExp(String.raw`^(?:function )?${name}(?: ?\(\))? ?\{`, "mu"));

  if (start === -1) return "";

  const line = text.slice(start).split("\n", 1).join("");

  return line.endsWith("}") ? line : text.slice(start, text.indexOf("\n}", start));
}

function cleanupsOf(text: string): string {
  const traps = Array.from(text.matchAll(/\btrap (?<command>'[^']*'|"[^"]*"|\w+) .*\bEXIT\b/gu));

  return traps
    .map(({ groups }) => {
      const command = groups?.["command"] ?? "";
      const [called = ""] = /^\w+/u.exec(command.replace(/^["']/u, "")) ?? [];

      return `${command}\n${bodyOf(text, called)}`;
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
  return Array.from(text.matchAll(FIXED_PORT)).flatMap(({ index, groups }) => {
    const name = groups?.["name"];
    const probed = name !== undefined && text.includes(`.listen(${name}`);

    return probed || HOLDS_LOCK.test(text) ? [] : [index];
  });
}

function longArguments(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(FROM_STDIN)).flatMap(({ groups }) => {
    const name = groups?.["name"] ?? "";

    return everyMatch(
      new RegExp(
        String.raw`^(?!\s*(?:printf|echo|if \[|case|\[\[?|\w+=(?!["']?\$\())).* "[^"\n]*\$\{?${name}\b\}?[^"\n]*"`,
        "gmu",
      ),
    )(text).filter((index) => !text.slice(index).split("\n", 1).join("").includes("<<<"));
  });
}

function earlyMigrations(text: string): ReadonlyArray<number> {
  return everyMatch(MIGRATION)(text).filter((index) => !PLACED_BUILD.test(text.slice(0, index)));
}

const RULES: ReadonlyArray<CommandRule> = [
  {
    files: SHARED_MACHINE,
    found: everyMatch(SHARED_IMAGE),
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
    files: SHELL_OR_JOB,
    found: everyMatch(HIDDEN_LOOKUP),
    why: "without its message and its exit code an unreachable remote looks like an answer; keep the code with || status=$?, or say with || { ...; } that the remote did not answer",
  },
  {
    files: WORKER_CONFIG,
    found: beforeAnother(/\bworkers_?dev\b"?: true/giu, /\bpreview_?urls\b"?: false/giu),
    why: "every old version of this Worker answers at its own preview address with the live data; set previewUrls to false",
  },
  {
    files: WORKER_CONFIG,
    found: beforeAnother(/\binvocation_?logs\b"?: true/giu, /\bredact_?query_?string\b"?: true/giu),
    why: "invocation logs keep the query string, which can hold a shared link; set redactQueryString to true",
  },
  {
    files: TOOL,
    found: everyMatch(/["']?\bai\b["']?\s*:\s*\{\s*["']?binding\b|\btype: "ai"|\bbindings\.ai\(/gu),
    why: "Workers AI bills the owner by use, so no Worker that a tool deploys binds it; leave the binding out",
  },
  {
    files: AUTOMATION,
    found: everyMatch(/\bnpm_config_\w+["']?\]?(?= ?=|:)/giu),
    why: "pnpm does not read npm_config_*; name the variable pnpm_config_*",
  },
  {
    files: AUTOMATION,
    found: everyMatch(
      /(?<!\bjob\.)\bstatus\b[}"')\]]*\s*(?:={2,3}|!==?|(?<=\$\{?status\}?["']?) = )\s*["']?(?:success|failure|cancelled|skipped|timed_out|action_required|neutral|stale)\b/gu,
    ),
    why: "the status of a run is only queued, in_progress, waiting or completed; how it ended, also action_required, is in its conclusion",
  },
  {
    files: INSTALLER,
    found: everyMatch(
      /\bnpm (?:install|i)\b[^\n]* ?(?:--global|-g)\b(?![^\n]*\.tgz\b)|\bpnpm add (?:--global|-g)\b|\bnix (?:profile (?:add|install)|run|shell) [^\n]*github:(?![^\n]*narHash)|\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo )?(?:(?:ba)?sh|tar|node|python3?)\b|\b(?:ba)?sh (?:<\(|-c "\$\()(?:curl|wget)\b|\b(?:pnpm dlx|pnpx|npx) |"(?:npx|pnpx)"|\b(?:pip3?|cargo|go) install\b|\buses: (?!\.\/)[\w./-]+@(?![0-9a-f]{40}\b)|^FROM (?!\S*@sha256:)\S+:\S+|^\s+image: (?!\S*@sha256:)\S+:\S+$/gmu,
    ),
    why: "this installs or runs a download that nothing compares with a pinned hash; fetch the file, check it with sha512sum --check, then install that file, and give a flake its narHash and an action its commit",
  },
  {
    files: INSTALLER,
    found: without(DOWNLOAD, CHECKS_HASH),
    why: "nothing compares this download with a pinned hash; check it with sha512sum --check before its first use",
  },
  {
    files: CHECKOUT_SCRIPT,
    found: without(
      /\bgit\b[^\n]* fetch [^\n]*--(?:depth|shallow-since)\b|"fetch",[^\]]*"--(?:depth|shallow-since)/gu,
      /is-shallow-repository/u,
    ),
    why: "a fetch with --depth turns a full clone into a shallow one; ask git rev-parse --is-shallow-repository first",
  },
  {
    files: ANY_BASH,
    found: everyMatch(
      /=~\s+(?:[^\s$"'\\]|\\.)*\(|^\s*(?:mapfile|readarray)\b|\b(?:declare|local|typeset) -[a-z]*A\b|\$\{\w+(?:,,?|\^\^?)\}|\|&|&>>|\bwait -n\b/gmu,
    ),
    why: "Bash 3.2, which macOS has, cannot run this; put a pattern with groups into a variable, read lines with while read, change case with tr, and use no associative array",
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
    found: everyMatch(
      /(?:\[\[?|\btest) -[defs] \S+(?: \]\]?)? \|\| [^\n]*\bbuild\b|\bif (?:\[\[?|test) ! -[defs] [^\n]*(?:\n[^\n]*)?\bbuild\b|\bimage (?:exists|inspect) [^\n]*\|\| [^\n]*\bbuild\b|\bif \(!existsSync\([^\n]*(?:\n[^\n]*)?\bbuild/gu,
    ),
    why: "this builds only when no earlier build is there, so it goes on with an old one after a change; always build",
  },
  {
    files: SHELL,
    found: without(/\bCOREPACK_ENABLE_NETWORK=0\b/gu, /\bCOREPACK_DEFAULT_TO_LATEST=0\b/u),
    why: "without COREPACK_DEFAULT_TO_LATEST=0 Corepack still asks the registry for the newest version, which fails with the network off",
  },
  {
    files: CHECKOUT_SCRIPT,
    found: without(
      /\b(?:agy|claude|gemini|grok)\b[^\n]* (?:-p|--print|--prompt)\b|\bcodex exec\b|\b(?:exec|spawn)\w*\(\s*"(?:agy|claude|codex|gemini|grok)"/gu,
      /\bmktemp -d\b[\s\S]*\bls-files\b[\s\S]*\ncd "/u,
    ),
    why: "this lets an outside model read the working folder, with the owner's private files that git ignores; run it in a temporary copy of the files that git ls-files names",
  },
];

export function commandProblems(sources: ReadonlyArray<Source>): ReadonlyArray<string> {
  return sources.flatMap(({ path, text }) => {
    const joined = text.replaceAll("\\\n", "  ");

    return RULES.filter(({ files }) => files.test(path)).flatMap(({ found, why }) =>
      found(joined).map((index) => {
        const line = text.slice(0, index).split("\n").length;

        return `${path}:${String(line)}: ${why}`;
      }),
    );
  });
}
