import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import { unescape as decodePath } from "node:querystring";

import { REPOSITORY_ROOT, escapeRegExp, textAt } from "./repository.ts";

const GIT_MS = 30_000;
const NOT_CHECKED = /(?:^|\/)(?:CHANGELOG|UPSTREAM)\.md$/u;
const FILE_EXTENSION =
  /\.(?:md|[cm]?[jt]sx?|jsonc?|jsonl|ya?ml|nix|css|html|sql|sh|toml|lock|txt|svg|png|jpe?g|webp|ico|csv|edn|example)$/u;

const FENCE = /^\s*(?:`{3,}|~{3,})/u;
const PLANNED = /not built/iu;
const SPAN = /`([^`\n]+)`/gu;
const PAIR = /`([^`\n]+)`(?: in |\s\()`([^`\n]+)`/gu;
const LINK = /\]\(([^)\s]+)\)/gu;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/u;
const PATH_SPAN = /^(?<path>[\w.@+\-/*]+?)(?:#[\w.-]+)?(?::(?<from>\d+)(?:-(?<to>\d+))?)?$/u;
const SYMBOL_SPAN = /^(?<chain>(?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*)(?:\(.*\))?$/u;

const PRODUCT_FILE = /^(?:src|web|extension)\//u;
const REPOSITORY_LINK =
  /https:\/\/github\.com\/KyaniteHQ\/threadsift\/blob\/main\/((?:[^\s"'`<>?#()]|\([^\s"'`<>?#()]*\))+)/gu;

interface PathRef {
  readonly span: string;
  readonly paths: ReadonlyArray<string>;
  readonly lines: readonly [from: number, to: number] | null;
}

function git(...args: ReadonlyArray<string>): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd: REPOSITORY_ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: GIT_MS,
  });

  if (status !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr.trim()}`);

  return stdout;
}

const listed = (...options: ReadonlyArray<string>): ReadonlyArray<string> =>
  git("ls-files", ...options, "-z")
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(REPOSITORY_ROOT, path)));

const tracked = new Set(listed("--cached"));
const files = new Set([...tracked, ...listed("--others", "--exclude-standard")]);
const directories = new Set<string>();
const failures: Array<string> = [];

for (const path of files) {
  for (let dir = posix.dirname(path); dir !== "."; dir = posix.dirname(dir)) directories.add(dir);
}

const topLevel = new Set(Array.from(files, (path) => path.split("/")[0] ?? path));

function resolved(raw: string, doc: string, relative: boolean): string | null {
  if (raw.startsWith("/")) return null;

  const path = relative ? posix.join(posix.dirname(doc), raw) : raw;

  return path.startsWith("../") ? null : path.replace(/\/$/u, "");
}

function isPath(path: string, directory: boolean): boolean {
  const [first = "", ...rest] = path.split("/");

  if (first.startsWith("@") || (rest.length > 0 && /^[^.]+\.[^.]/u.test(first))) return false;

  if (path.includes("*")) return rest.length > 0;

  if (rest.length === 0) return topLevel.has(first);

  return directory || FILE_EXTENSION.test(path) || topLevel.has(first);
}

function parsePath(span: string, doc: string): PathRef | null {
  const { path: raw = "", from, to = from } = PATH_SPAN.exec(span)?.groups ?? {};
  const relative = /^\.{1,2}\//u.test(raw);
  const path = resolved(raw, doc, relative);

  if (path === null || !isPath(path, raw.endsWith("/"))) return null;

  return {
    span,
    paths: relative ? [path] : [path, posix.join(posix.dirname(doc), path)],
    lines: from === undefined || to === undefined ? null : [Number(from), Number(to)],
  };
}

function linkRefs(text: string, doc: string): ReadonlyArray<PathRef> {
  return Array.from(text.replaceAll(SPAN, "").matchAll(LINK)).flatMap(([, link = ""]) => {
    const target = link.split(/[#?]/u)[0] ?? "";
    const path = target === "" || SCHEME.test(target) ? null : resolved(target, doc, true);

    return path === null ? [] : [{ span: target, paths: [path], lines: null }];
  });
}

const isIgnored = (path: string): boolean =>
  [path, `${path}/`].some(
    (candidate) =>
      spawnSync("git", ["check-ignore", "-q", "--", candidate], {
        cwd: REPOSITORY_ROOT,
        timeout: GIT_MS,
      }).status === 0,
  );

function problemOf({ paths, lines }: PathRef): string | null {
  if (paths.some((path) => path.includes("*"))) {
    const isFound = paths.some((glob) => [...files].some((path) => posix.matchesGlob(path, glob)));

    return isFound ? null : "matches no file";
  }

  const file = paths.find((path) => files.has(path));

  if (file === undefined) {
    return paths.some((path) => directories.has(path) || isIgnored(path)) ? null : "does not exist";
  }

  if (lines === null) return null;

  const total = textAt(file).replace(/\n$/u, "").split("\n").length;
  const [from, to] = lines;

  return from < 1 || to < from || to > total
    ? `names lines ${String(from)}-${String(to)}, and ${file} has ${String(total)} lines`
    : null;
}

function symbolProblem(symbol: string, { paths }: PathRef): string | null {
  const chain = SYMBOL_SPAN.exec(symbol)?.groups?.["chain"];
  const file = paths.find((path) => files.has(path));

  if (chain === undefined || file === undefined) return null;

  const text = textAt(file);
  const isNamed = chain
    .split(".")
    .every((name) => new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`, "u").test(text));

  return isNamed ? null : `does not appear in ${file}`;
}

for (const doc of tracked) {
  if (!doc.endsWith(".md") || NOT_CHECKED.test(doc)) continue;

  let isFenced = false;

  for (const [index, text] of textAt(doc).split("\n").entries()) {
    const at = `${doc}:${String(index + 1)}`;

    if (FENCE.test(text)) {
      isFenced = !isFenced;
      continue;
    }

    const spans = isFenced
      ? (text.split(/\s{2,}/u)[0] ?? "").split(/,\s*/u).map((token) => token.trim())
      : Array.from(text.matchAll(SPAN), ([, span = ""]) => span);
    const refs = [
      ...spans.flatMap((span) => parsePath(span, doc) ?? []),
      ...(isFenced ? [] : linkRefs(text, doc)),
    ];

    for (const ref of PLANNED.test(text) ? [] : refs) {
      const problem = problemOf(ref);

      if (problem !== null) failures.push(`${at}: \`${ref.span}\` ${problem}`);
    }

    for (const [, symbol = "", span = ""] of isFenced ? [] : text.matchAll(PAIR)) {
      const ref = parsePath(span, doc);
      const problem = ref === null ? null : symbolProblem(symbol, ref);

      if (problem !== null) failures.push(`${at}: \`${symbol}\` ${problem}`);
    }
  }
}

for (const path of tracked) {
  if (!PRODUCT_FILE.test(path)) continue;

  for (const [, link = ""] of textAt(path).matchAll(REPOSITORY_LINK)) {
    const target = decodePath(link);

    if (!tracked.has(target)) failures.push(`${path}: \`${target}\` is not tracked`);
  }
}

if (failures.length > 0) {
  process.stderr.write(
    `${failures.join("\n")}\n${String(failures.length)} broken doc references\n`,
  );
  process.exit(1);
}
