import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SHELL_TEXTS = "bot/**/*.{sh,md}";
const REDIRECT = /(?<![>&\d])>\s*"(?<target>[^"\n]+)"/gu;
const SUFFIXED = /^\$\{?\w+\}?\.(?:part|tmp|new|join)$/u;
const SHARED = /^\$HERE\/tmp\//u;
const DOWNLOAD =
  /\bcurl\b(?:"[^"\n]*"|[^;|&\n"])*?\s(?:-[A-Za-z]*o|--output)\s+"(?<target>[^"\n]+)"/gu;
const FUNCTION = /(?<![\w$-])(?<name>\w+)\(\)\s*[({]/gu;
const COMMAND_AHEAD = String.raw`(?<=(?:^|[;&|({!]|\b(?:then|do|else|if|while|until))[ \t]*)`;
const VARIABLE = /^\$\{?(?<name>\w+)\}?(?<rest>\/|$)/u;
const POSITIONAL = /^\d+$/u;
const MARKER =
  /`(?<path>~\/threadsift\/state\/[\w-]+)` (?:is missing, create it|does not exist, create it)/gu;
const CREATED = /\bcreate `(?<path>~\/threadsift\/state\/[\w-]+)`/gu;
const REMOVED = /(?:rm -f|[Dd]elete) `?(?<path>~\/threadsift\/state\/[\w-]+)/gu;

interface ShellText {
  readonly path: string;
  readonly text: string;
  readonly joined: string;
}

const texts: ReadonlyArray<ShellText> = globSync(SHELL_TEXTS, { cwd: ROOT })
  .toSorted()
  .map((path) => {
    const text = readFileSync(join(ROOT, path), "utf8");

    return { path, text, joined: text.replaceAll("\\\n", "  ") };
  });

function placeOf({ path, text }: ShellText, index: number): string {
  return `${path}:${String(text.slice(0, index).split("\n").length)}`;
}

function sharedNames(source: ShellText): Array<string> {
  return [...source.joined.matchAll(REDIRECT)].flatMap(({ index, groups }) => {
    const target = groups?.["target"] ?? "";

    return SUFFIXED.test(target) || SHARED.test(target)
      ? [
          `${placeOf(source, index)}: two runs at once write ${target} over each other. Write to a name that mktemp made in the same folder, then move it into place (part_of, stored_file).`,
        ]
      : [];
  });
}

function afterQuote(text: string, opened: number): number {
  let at = opened + 1;

  while (at < text.length && text[at] !== '"') {
    if (text.startsWith("$(", at)) at = afterSubstitution(text, at);
    else at += text[at] === "\\" ? 2 : 1;
  }

  return at + 1;
}

function afterSubstitution(text: string, opened: number): number {
  let at = opened + 2;

  while (at < text.length && text[at] !== ")") at = afterPiece(text, at);

  return at + 1;
}

function afterPiece(text: string, at: number): number {
  if (text[at] === '"') return afterQuote(text, at);

  if (text.startsWith("$(", at)) return afterSubstitution(text, at);

  if (text[at] === "'") {
    const closed = text.indexOf("'", at + 1);

    return closed === -1 ? text.length : closed + 1;
  }

  return at + (text[at] === "\\" ? 2 : 1);
}

function wordsFrom(text: string, start: number): ReadonlyArray<string> {
  const words: Array<string> = [];
  let at = start;

  while (at < text.length && !/[\n;|&)]/u.test(text[at] ?? "")) {
    const from = at;

    while (at < text.length && !/[\s;|&)]/u.test(text[at] ?? "")) at = afterPiece(text, at);

    if (at === from) at += 1;
    else words.push(text.slice(from, at).replaceAll(/^"|"$/gu, ""));
  }

  return words;
}

function functionAround(text: string, index: number): string | null {
  const opened = [...text.slice(0, index).matchAll(FUNCTION)].at(-1);
  const closed = /^[)}]/mu.test(text.slice(opened?.index ?? 0, index));

  return closed ? null : (opened?.groups?.["name"] ?? null);
}

function isGivenPrivate(text: string, position: number, index: number, depth: number): boolean {
  const name = functionAround(text, index);

  if (name === null) return false;

  const calls = [...text.matchAll(new RegExp(String.raw`${COMMAND_AHEAD}${name}(?=[ \t])`, "gmu"))];

  return (
    calls.length > 0 &&
    calls.every((call) =>
      isPrivate(
        text,
        wordsFrom(text, call.index + name.length)[position - 1] ?? "",
        call.index,
        depth + 1,
      ),
    )
  );
}

function isPrivate(text: string, target: string, index: number, depth = 0): boolean {
  const named = VARIABLE.exec(target)?.groups;
  const name = named?.["name"];

  if (name === undefined || depth > 3) return false;

  if (POSITIONAL.test(name)) return isGivenPrivate(text, Number(name), index, depth);

  const assigned = [
    ...text.matchAll(new RegExp(String.raw`(?:^|[\s;(])${name}="?(?<value>[^"\n;]+)`, "gmu")),
  ];
  const nearest = assigned.findLast((each) => each.index < index) ?? assigned[0];
  const value = nearest?.groups?.["value"] ?? "";

  return value.startsWith("$(mktemp") || isPrivate(text, value, nearest?.index ?? index, depth + 1);
}

function directDownloads(source: ShellText): Array<string> {
  return [...source.joined.matchAll(DOWNLOAD)].flatMap(({ index, groups }) => {
    const target = groups?.["target"] ?? "";

    return isPrivate(source.joined, target, index)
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
