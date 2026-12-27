import { uncheckedDownloads } from "./download-rules.ts";
import { asShell } from "./shell-view.ts";
import type { Source } from "./workflow-files.ts";

interface CommandRule {
  readonly files: (source: Source) => boolean;
  readonly found: (text: string, path: string) => ReadonlyArray<number>;
  readonly why: string;
}

const within =
  (paths: RegExp) =>
  ({ path }: Source): boolean =>
    paths.test(path);

const isCode = within(/\.[cm]?[jt]s$/u);

export const isShell = ({ path, text }: Source): boolean =>
  path.endsWith(".sh") || /^#!.*\b(?:ba|da|z)?sh\b/u.test(text);

const EVERY_FILE = within(/^/u);
const AUTOMATION = within(/^(?!Containerfile$)/u);
const SHARED_MACHINE = within(/^(?!Containerfile$|\.github\/|bot\/)/u);
const PINNED = within(/^(?!\w[\w.]*\.config\.ts$)/u);
const TOOL = within(/^(?:bot|smoke|tools)\//u);
const PORTABLE = (source: Source): boolean =>
  isShell(source) && !/^(?:bot|tools\/git-hooks)\//u.test(source.path);
const SHELL_OR_JOB = (source: Source): boolean =>
  isShell(source) || /^\.github\/|^devenv\.nix$/u.test(source.path);

const PLACED_BUILD =
  /\bcf build\b|\brun build(?![\w:])|\brun build:(?:local|worker)\b|\bdeploy\b[^\n]*--dry-run\b|"--dry-run"\]|\bdownload-artifact\b/u;
const MIGRATION =
  /\bmigrations apply\b(?![^\n]*--local)|\bd1 execute\b(?=[^\n]*--file)(?![^\n]*--local)|\bdrizzle-kit (?:migrate|push)\b|"migrations",\s*"apply"(?![^;]*"--local")/gu;
const MODEL =
  /\b(?:agy|claude|gemini|grok)\b[^\n]* (?:-p|--print|--prompt)\b|\bcodex exec\b|\b(?:exec|spawn)\w* (?:agy|claude|codex|gemini|grok)\b/gu;
const SCRATCH_FOLDER =
  /\b(?<shell>\w+)=["']?\$\(mktemp -d|\bconst (?<code>\w+) = (?:await )?mkdtemp|\binScratch\b[^\n]*\((?<given>\w+)/gu;
const WHOLE_COPY = /\bcp -\w*[aRr]|\brsync\b|\bcpSync\(|\bcp\([^\n]*recursive/u;
const SAYS = String.raw`(?=\S)(?!(?:[({] ?)?(?:echo|printf|die|fail|stop|exit|throw|return|console|process)\b)`;
const STALE_BUILD = new RegExp(
  [
    String.raw`(?:\[\[?|\btest) -[defs] \S+(?: \]\]?)? \|\| ${SAYS}[^\n]*\bbuild\b`,
    String.raw`\bif (?:\[\[?|test) ! -[defs] [^\n]*?(?:;|\n)\s*then\s+${SAYS}[^\n]*\bbuild\b`,
    String.raw`\bimage (?:exists|inspect) [^\n]*\|\| ${SAYS}[^\n]*\bbuild\b`,
    String.raw`\bif \(!existsSync[ (][^\n{)]*\)+(?!\))\s*\{?\s*${SAYS}[^\n]*\bbuild`,
    String.raw`-[defs] [^\n]*\b(?:build|dist)\b[^\n]* && (?:exit|return)\b`,
  ].join("|"),
  "gu",
);
const COUNTED_PAUSE =
  /\bsleep ["']?\$?\{?(?<step>\w+)\}?["']?(?=\s)[\s\S]{0,300}?(?:\b\w+ ?\+= ?\$?\{?\k<step>\b|\$\(\([^\n]*[+-] ?\$?\{?\k<step>\b)/gu;
const REMOTE = String.raw`\b(?:git\b[^\n]* (?:clone|fetch|ls-remote|pull|push)|gh (?:api|pr|release|repo|run) ?(?:list|view)?|skopeo inspect|imagetools inspect|manifest inspect|crane \w+|curl|wget)\b(?![^\n]*%\{http_code\})`;
const HIDDEN_LOOKUP = new RegExp(
  String.raw`${REMOTE}[^\n]*(?:(?:2> ?(?:&1|\/dev\/null)|&> ?\/dev\/null)(?![^\n]*\|\| ?(?:\{|return\b|\w+=["']?\$\?))|\|\| ?(?:true\b|:(?=\s|\)|$)|echo\b|printf\b|\w+=(?!["']?\$\?)))`,
  "gmu",
);
const PROBED_PORT =
  /\.listen\(0\b|\bbind\(\([^()\n]*, ?0\)\)|\bgetsockname\(\)|\bss -\w*l\w*\b|\blsof -\w*i/gu;
const SHARED_IMAGE =
  /(?:--tag[ =]|\bimage ?= ?"?|\blocalhost\/)["']?(?:localhost\/)?[\w.-]+:[\w-]*\w\b(?![\w-]*\$)|\b(?:docker|podman) [^\n]*(?: -t | --(?:name|tag)[ =])["']?[\w./-]+(?::[\w.-]+)?(?![\w./:-]*\$)(?=["'\s])|"(?:--name|--tag|-t)",\s*"[^"]+"|\b(?:const|let) \w*[iI]mage\w* = "[\w.-]+"|\b(?:docker|podman) (?:network|pod|volume) create [\w-]+(?=\s|$)/gmu;
const FIXED_PORT =
  /\b(?:const|let) (?<name>\w*port\w*) = \d[\d_]{3,5};|\bport: \d{4,5}\b|^\s*(?:export |local )?\w*PORT=["']?\d{4,5}\b|--port[ =]["']?\d{4,5}\b|"--port",\s*"\d+"|\b(?:docker|podman) [^\n]* (?:-p|--publish)[ =]["']?(?:[\d.]+:)?\d{4,5}:|\bhttp\.server \d{4,5}\b|\.listen\(\d{4,5}\b|(?<!(?:\?\?|\|\||:-) ?["'`]?)\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{4,5}\b|\bPORT["']?\]?: ?["']\d{4,5}["']/gimu;
const TEMPORARY =
  /^[ \t]*(?:(?:declare|export|local|readonly)(?: -\w+)? )?(?<name>\w+)=["']?(?:(?:\$\(|`)mktemp\b|\/tmp\/|\$\{?TMPDIR\b)/gmu;
const UNNAMED_TEMPORARY = /(?<!=["']?)\$\(mktemp\b/gu;
const FROM_STDIN =
  /^[ \t]*(?:(?:local|readonly) )?(?<name>\w+)=["']?\$\((?:cat|cat -|< ?\/dev\/stdin)\)["']?$|(?<!\b(?:until|while) [^\n]*)\bread (?:-\w+ )*-\w*d ?(?:""|'')(?: -\w+)* (?<read>\w+)|\S "\$\((?:cat|cat -)\)"/gmu;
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

  const named = Array.from(text.matchAll(TEMPORARY)).flatMap(({ index, groups }) => {
    const use = new RegExp(String.raw`\$\{?${groups?.["name"] ?? ""}\b`, "u");

    const [, list] = new RegExp(String.raw`(\w+)\+=\([^\n]*${use.source}`, "u").exec(text) ?? [];
    const isListed =
      list !== undefined && new RegExp(String.raw`\$\{${list}\[`, "u").test(cleanups);

    return isListed || use.test(cleanups) || use.test(told) ? [] : [index];
  });

  return [...named, ...everyMatch(UNNAMED_TEMPORARY)(text)];
}

function argumentsAt(text: string, open: number): string {
  let depth = 0;

  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    else if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open, at + 1);
    }
  }

  return text.slice(open);
}

function claimsPort(text: string, name: string): boolean {
  return Array.from(text.matchAll(new RegExp(String.raw`\.listen\([^\n;]*\b${name}\b`, "gu"))).some(
    ({ index }) => text.slice(index).split("\n}", 1).join("").includes("EADDRINUSE"),
  );
}

function locksPort(text: string, name: string): boolean {
  const uses = new RegExp(String.raw`\b${name}\b`, "u");

  return Array.from(text.matchAll(/\bawait lock\w*(?=\()/gu)).some(({ index, 0: called }) => {
    const passed = argumentsAt(text, index + called.length);
    const helpers = Array.from(passed.matchAll(/\b[a-z]\w*(?=\()/gu), ([helper]) =>
      text
        .split(new RegExp(String.raw`\b(?:const ${helper} =|function ${helper}\()`, "u"))[1]
        ?.split(/\n(?:\}|\S)|;\n/u, 1)
        .join(""),
    );

    return [passed, ...helpers].some((part) => part !== undefined && uses.test(part));
  });
}

function fixedPorts(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(FIXED_PORT)).flatMap(({ index, groups }) => {
    const name = groups?.["name"];

    return name !== undefined && (claimsPort(text, name) || locksPort(text, name)) ? [] : [index];
  });
}

function longArguments(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(FROM_STDIN)).flatMap(({ index, groups }) => {
    const name = groups?.["name"] ?? groups?.["read"];

    if (name === undefined) return [index];

    return everyMatch(
      new RegExp(
        String.raw`^(?!\s*(?:(?:printf|echo)(?![^\n]*\$\()|if \[|case|\[\[?|\w+=(?!["']?\$\())).* "[^"\n]*\$\{?${name}\b\}?[^"\n]*"`,
        "gmu",
      ),
    )(text).filter((at) => !text.slice(at).split("\n", 1).join("").includes("<<<"));
  });
}

function unitStarts(text: string, path: string): ReadonlyArray<number> {
  const heads = path.endsWith("package.json")
    ? /^/gmu
    : path.startsWith(".github/")
      ? /^ {2}[\w-]+:\s*$/gmu
      : path === "devenv.nix"
        ? /^\s*(?:"[\w:-]+"|\w+) = (?:\{|'')$/gmu
        : /^(?![\s\S])/gu;

  return [0, ...everyMatch(heads)(text)];
}

function earlyMigrations(text: string, path: string): ReadonlyArray<number> {
  const starts = unitStarts(text, path);

  return everyMatch(MIGRATION)(text).filter((index) => {
    const start = starts.findLast((each) => each <= index) ?? 0;
    const [line = ""] = text.slice(start).split("\n", 1);
    const isAlone = path.endsWith("package.json") && !/\b(?:build|deploy)\b/u.test(line);

    return !isAlone && !PLACED_BUILD.test(text.slice(start, index));
  });
}

function modelsInCheckout(text: string): ReadonlyArray<number> {
  const folders = Array.from(
    text.matchAll(SCRATCH_FOLDER),
    ({ groups }) => groups?.["shell"] ?? groups?.["code"] ?? groups?.["given"] ?? "",
  );
  const isCopied = WHOLE_COPY.test(text);

  return everyMatch(MODEL)(text).filter((index) => {
    const [, entered] = /[\s\S]*\bcd "?\$\{?(\w+)/u.exec(text.slice(0, index)) ?? [];
    const [command = ""] = text.slice(index).split(/;|\n(?=\S)/u, 1);
    const isAway = folders.some(
      (folder) =>
        folder === entered ||
        new RegExp(String.raw`(?:-C|--cd|--cwd|\bcwd:)[ =]["']?(?:\$\{?)?${folder}\b`, "u").test(
          command,
        ),
    );

    return isCopied || !isAway;
  });
}

function openPreviews(text: string, path: string): ReadonlyArray<number> {
  const closed = /\bpreview_?urls\b["']?\s*[:=]\s*false\b/giu;
  const others = everyMatch(/\bpreview_?urls\b["']?\s*[:=](?!\s*(?:false\b|boolean\b|z\.))/giu)(
    text,
  );
  const open = beforeAnother(/\bworkers_?dev\b["']?\s*[:=]\s*true\b/giu, closed)(text);
  const silent = /wrangler|cloudflare\.config/u.test(path)
    ? beforeAnother(/\bcompatibility_?date\b["']?\s*[:=]/giu, /\bpreview_?urls\b/giu)(text)
    : [];

  return others.length > 0 ? others : open.length > 0 ? open : silent;
}

const MISSED_REDACTIONS = beforeAnother(
  /\binvocation_?logs\b"?: true/giu,
  /\bredact_?query_?string\b"?: true/giu,
);

function loggedQueries(text: string): ReadonlyArray<number> {
  const byDefault = everyMatch(/\bobservability\b"?: \{\s*"?enabled"?: true/gu)(text);
  const isSaid = /\binvocation_?logs\b|\bredact_?query_?string\b"?: true/iu.test(text);

  return [...MISSED_REDACTIONS(text), ...(isSaid ? [] : byDefault)];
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
    files: SHELL_OR_JOB,
    found: everyMatch(PROBED_PORT),
    why: "another process can take this port between the look and the start that uses its number; start the server on port 0 and read the port it reports",
  },
  {
    files: SHELL_OR_JOB,
    found: everyMatch(COUNTED_PAUSE),
    why: "this wait adds up its pauses and leaves out the time that each try takes, so it can run far past its limit; compare SECONDS with a deadline",
  },
  {
    files: SHELL_OR_JOB,
    found: everyMatch(HIDDEN_LOOKUP),
    why: "without its message and its exit code an unreachable remote looks like an answer; keep the code with || status=$?, or say with || { ...; } that the remote did not answer",
  },
  {
    files: EVERY_FILE,
    found: openPreviews,
    why: "every old version of this Worker answers at its own preview address with the live data; set previewUrls to false, written out",
  },
  {
    files: EVERY_FILE,
    found: loggedQueries,
    why: "invocation logs keep the query string, which can hold a shared link; set redactQueryString to true",
  },
  {
    files: TOOL,
    found: everyMatch(
      /["']?\bai\b["']?\s*:\s*\{\s*["']?binding\b|\btype: "ai"|^\s*\[(?:\w+\.)*ai\]\s*$|\bbindings\.ai\(/gmu,
    ),
    why: "Workers AI bills the owner by use, so no Worker that a tool deploys binds it; leave the binding out",
  },
  {
    files: AUTOMATION,
    found: everyMatch(/\bnpm_config_\w+["']?\]?(?= ?=|:)(?!=\S*(?: \w+=\S*)* npm )/giu),
    why: "pnpm does not read npm_config_*; name the variable pnpm_config_*",
  },
  {
    files: AUTOMATION,
    found: everyMatch(
      /(?<!\bjob\.)\bstatus\b[}"')\]]*\s*(?:={2,3}|!==?|(?<=\$\{?status\}?["']?) = )\s*["']?(?:success|failure|cancelled|skipped|timed_out|action_required|neutral|stale)\b|--json [\w,]*\bstatus[\s,"')][^\n]*\b(?:success|failure|cancelled)\b|\[[^\]\n]*["'](?:success|failure|cancelled|skipped)["'][^\]\n]*\]\.includes\([\w.]*\bstatus\)|\bcase "?\$\{?status\}?"? in\s*(?:success|failure|cancelled)\b/gu,
    ),
    why: "the status of a run is only queued, in_progress, waiting or completed; how it ended, also action_required, is in its conclusion",
  },
  {
    files: PINNED,
    found: everyMatch(
      /\bnpm (?:install|i)\b[^\n]* ?(?:--global|-g)\b(?![^\n]*\.tgz\b)|\bpnpm add (?:--global|-g)\b|\bnix (?:profile (?:add|install)|run|shell) [^\n]*github:(?![^\n]*narHash)|\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo )?(?:(?:ba)?sh|tar|node|python3?)\b|\b(?:ba)?sh (?:<\(|-c "\$\()(?:curl|wget)\b|\b(?:bunx|pnpm dlx|pnpx|npx|uvx) |^ADD (?![^\n]*--checksum=)[^\n]*\bhttps?:|--from=(?!\S*@sha256:)[\w.-]+\/\S+:\S+|"(?:npx|pnpx)"|\b(?:pip3?|cargo|go) install\b|\buses: (?!\.\/)[\w./-]+@(?![0-9a-f]{40}\b)|^FROM (?!\S*@sha256:)\S+:\S+|^\s+image: (?!\S*@sha256:)\S+:\S+$/gmu,
    ),
    why: "this installs or runs a download that nothing compares with a pinned hash; fetch the file, check it with sha512sum --check, then install that file, and give a flake its narHash and an action its commit",
  },
  {
    files: PINNED,
    found: uncheckedDownloads,
    why: "nothing compares this download with a pinned hash; check it with sha512sum --check before its first use",
  },
  {
    files: SHARED_MACHINE,
    found: without(
      /\bgit\b[^\n]* (?:fetch|pull) [^\n]*--(?:depth|shallow-since)\b/gu,
      /is-shallow-repository/u,
    ),
    why: "a fetch with --depth turns a full clone into a shallow one; ask git rev-parse --is-shallow-repository first",
  },
  {
    files: PORTABLE,
    found: everyMatch(
      /=~\s+(?:[^\s$"'\\]|\\.)*\(|^\s*(?:mapfile|readarray)\b|\b(?:declare|local|typeset) -[a-z]*[An]\b|\$\{\w+\[-\d|\bprintf ["']?[^\n]*%\(|\[\[ -v |\$\{\w+(?:,,?|\^\^?)\}|\|&|&>>|\bwait -n\b/gmu,
    ),
    why: "Bash 3.2, which macOS has, cannot run this; put a pattern with groups into a variable, read lines with while read, change case with tr, and use no associative array",
  },
  {
    files: isShell,
    found: keptTemporaries,
    why: "nothing removes this temporary file when a later command fails; remove it in a trap on EXIT",
  },
  {
    files: isShell,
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
    found: everyMatch(STALE_BUILD),
    why: "this builds only when no earlier build is there, so it goes on with an old one after a change; always build",
  },
  {
    files: AUTOMATION,
    found: without(
      /\bCOREPACK_ENABLE_NETWORK\b["']?\s*[:=]\s*["']?0\b/gu,
      /\bCOREPACK_DEFAULT_TO_LATEST\b["']?\s*[:=]\s*["']?0\b/u,
    ),
    why: "without COREPACK_DEFAULT_TO_LATEST=0 Corepack still asks the registry for the newest version, which fails with the network off",
  },
  {
    files: SHARED_MACHINE,
    found: modelsInCheckout,
    why: "this lets an outside model read the working folder, with the owner's private files that git ignores; run it in a temporary copy of the files that git ls-files names",
  },
];

export function commandProblems(sources: ReadonlyArray<Source>): ReadonlyArray<string> {
  return sources.flatMap((source) => {
    const { path, text } = source;
    const shown = isCode(source) ? asShell(text) : text.replaceAll("\\\n", "  ");
    const lines = isCode(source) ? shown : text;

    const said = RULES.filter(({ files }) => files(source)).flatMap(({ found, why }) =>
      found(shown, path).map((index) => {
        const line = lines.slice(0, index).split("\n").length;

        return `${path}:${String(line)}: ${why}`;
      }),
    );

    return [...new Set(said)];
  });
}
