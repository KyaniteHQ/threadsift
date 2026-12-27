import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SHELL_TEXTS = "bot/**/*.{sh,md}";
const REDIRECT = /(?<![>&\d])>\s*"(?<target>[^"\n]+)"/gu;
const SUFFIXED = /^\$\{?\w+\}?\.(?:part|tmp|new|join)$/u;
const SHARED = /^\$HERE\/tmp\//u;
const DOWNLOAD = /\bcurl\b(?:"[^"\n]*"|[^;|&\n"])*?\s(?:-o|--output)\s+"(?<target>[^"\n]+)"/gu;
const VARIABLE = /^\$\{?(?<name>\w+)\}?(?<rest>\/|$)/u;
const POSITIONAL = /^\d+$/u;
const MARKER =
  /`(?<path>~\/threadsift\/state\/[\w-]+)` (?:is missing, create it|does not exist, create it)/gu;
const CREATED = /\bcreate `(?<path>~\/threadsift\/state\/[\w-]+)`/gu;
const REMOVED = /(?:rm -f|[Dd]elete) `?(?<path>~\/threadsift\/state\/[\w-]+)/gu;

interface ShellText {
  readonly path: string;
  readonly text: string;
}

const texts: ReadonlyArray<ShellText> = globSync(SHELL_TEXTS, { cwd: ROOT })
  .toSorted()
  .map((path) => ({ path, text: readFileSync(join(ROOT, path), "utf8") }));

function placeOf({ path, text }: ShellText, index: number): string {
  return `${path}:${String(text.slice(0, index).split("\n").length)}`;
}

function sharedNames(source: ShellText): Array<string> {
  return [...source.text.matchAll(REDIRECT)].flatMap(({ index, groups }) => {
    const target = groups?.["target"] ?? "";

    return SUFFIXED.test(target) || SHARED.test(target)
      ? [
          `${placeOf(source, index)}: two runs at once write ${target} over each other. Write to a name that mktemp made in the same folder, then move it into place (part_of, stored_file).`,
        ]
      : [];
  });
}

function isPrivate(text: string, target: string, depth = 0): boolean {
  const named = VARIABLE.exec(target)?.groups;
  const name = named?.["name"];

  if (name === undefined || depth > 3) return false;

  if (POSITIONAL.test(name)) return true;

  const assigned = new RegExp(String.raw`(?:^|[\s;(])${name}="?(?<value>[^"\n;]+)`, "mu").exec(
    text,
  );
  const value = assigned?.groups?.["value"] ?? "";

  return value.startsWith("$(mktemp") || isPrivate(text, value, depth + 1);
}

function directDownloads(source: ShellText): Array<string> {
  return [...source.text.matchAll(DOWNLOAD)].flatMap(({ index, groups }) => {
    const target = groups?.["target"] ?? "";

    return isPrivate(source.text, target)
      ? []
      : [
          `${placeOf(source, index)}: curl writes ${target} before anything checked the download, so a failed fetch or checksum leaves a broken install. Download into a folder that mktemp -d made, check it there, then move the files.`,
        ];
  });
}

const removed = new Set(
  texts.flatMap(({ text }) =>
    Array.from(text.matchAll(REMOVED), ({ groups }) => groups?.["path"] ?? ""),
  ),
);

function lastingMarkers(source: ShellText): Array<string> {
  return [MARKER, CREATED]
    .flatMap((created) => Array.from(source.text.matchAll(created)))
    .flatMap(({ index, groups }) => {
      const marker = groups?.["path"] ?? "";

      return removed.has(marker)
        ? []
        : [
            `${placeOf(source, index)}: nothing removes ${marker}, so the bot alerts the owner once and never again. Add the step that runs rm -f on it when the cause is gone.`,
          ];
    });
}

const problems = [sharedNames, directDownloads, lastingMarkers].flatMap((check) =>
  texts.flatMap((source) => check(source)),
);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
