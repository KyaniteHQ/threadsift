import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SHELL_TEXTS = "bot/**/*.{sh,md}";
const RUN_UNSEEN = /\b(?:curl|wget)\b[^\n;|]*(?:\|[ \t]*(?:sudo[ \t]+)?(?:tar|bash|sh|zsh)\b)/gmu;
const COMMAND = /(?<name>curl|wget)(?=[ \t])/u;
const OUTPUT_OPTION = /^(?:-[A-Za-z]*[oO]|--output|--output-document)$/u;
const FUNCTION = /(?<![\w$-])(?<name>\w+)\(\)\s*[({]/gu;
const COMMAND_AHEAD = "(?<=(?:^|[;&|({!`]|\\b(?:then|do|else|if|while|until))[ \\t]*)";
const VARIABLE = /^\$\{?(?<name>\w+)\}?(?:\/|$)/u;
const POSITIONAL = /^\d+$/u;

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

  while (at < text.length && !/[\n;|&)`]/u.test(text[at] ?? "")) {
    const from = at;

    while (at < text.length && !/[\s;|&)`]/u.test(text[at] ?? "")) at = afterPiece(text, at);

    if (at === from) at += 1;
    else words.push(text.slice(from, at).replaceAll('"', ""));
  }

  return words;
}

function functionAround(text: string, index: number): string | null {
  const opened = [...text.slice(0, index).matchAll(FUNCTION)].at(-1);
  const closed = /^[)}]/mu.test(text.slice(opened?.index ?? 0, index));

  return closed ? null : (opened?.groups?.["name"] ?? null);
}

function assignedTo(text: string, name: string, index: number) {
  const assigned = [
    ...text.matchAll(new RegExp(String.raw`(?:^|[\s;(])${name}="?(?<value>[^"\n;]+)`, "gmu")),
  ];
  const nearest = assigned.findLast((each) => each.index < index) ?? assigned[0];

  return { value: nearest?.groups?.["value"] ?? "", at: nearest?.index ?? index };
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

  const { value, at } = assignedTo(text, name, index);

  return value.startsWith("$(mktemp") || isPrivate(text, value, at, depth + 1);
}

interface Download {
  readonly index: number;
  readonly by: string;
  readonly target: string;
}

function targetsOf(name: string, words: ReadonlyArray<string>): ReadonlyArray<string> {
  return words.flatMap((word, place) => {
    if (word === "--remote-name" || (name === "curl" && /^-[A-Za-z]*O$/u.test(word))) return ["."];

    if (word.startsWith("--output=")) return [word.slice("--output=".length)];

    return OUTPUT_OPTION.test(word) || word === ">" ? (words[place + 1] ?? []) : [];
  });
}

function downloadsIn({ joined }: ShellText): ReadonlyArray<Download> {
  return [...joined.matchAll(new RegExp(`${COMMAND_AHEAD}${COMMAND.source}`, "gmu"))].flatMap(
    ({ index, groups }) => {
      const by = groups?.["name"] ?? "";

      return targetsOf(by, wordsFrom(joined, index + by.length)).flatMap((target) =>
        target.startsWith("/dev/") ? [] : [{ index, by, target }],
      );
    },
  );
}

function isSafe({ joined }: ShellText, { index, target }: Download): boolean {
  if (isPrivate(joined, target, index)) return true;

  if (/^[$~/]/u.test(target)) return false;

  const line = joined.slice(joined.lastIndexOf("\n\n", index) + 1, index);
  const moved = [...line.matchAll(new RegExp(`${COMMAND_AHEAD}cd(?=[ \\t])`, "gmu"))].at(-1);

  return (
    moved !== undefined &&
    isPrivate(joined, wordsFrom(line, moved.index + "cd".length)[0] ?? "", index)
  );
}

function directDownloads(source: ShellText): Array<string> {
  const written = downloadsIn(source).flatMap((download) =>
    isSafe(source, download)
      ? []
      : [{ index: download.index, does: `${download.by} writes ${download.target}` }],
  );
  const run = [...source.joined.matchAll(RUN_UNSEEN)].map(({ index }) => ({
    index,
    does: "this unpacks or runs a download",
  }));

  return [...written, ...run].map(
    ({ index, does }) =>
      `${placeOf(source, index)}: ${does} before anything checked the download, so a failed fetch or checksum leaves a broken install. Download into a folder that mktemp -d made, check it there, then move the files.`,
  );
}

const problems = texts.flatMap((source) => directDownloads(source));

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
