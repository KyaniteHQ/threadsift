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
const EXPANSION = /\$\{?(?<name>\w+)\}?/gu;
const STATE = /(?<![\w.-])state\/(?<name>(?:[\w-]|\.(?=[\w$])|\$\{?\w+\}?|\*)+)/gu;
const IN_STATE =
  /(?<![\w$-])(?<variable>\w+)="?(?<value>[^"\s;]*(?<![\w.-])state(?:\/[^"\s;]*)?)"?(?=[\s;]|$)/gmu;
const TEST_AHEAD = String.raw`(?<=(?:\[|\btest|&&|\|\||!)[ \t]+)-[defrswx][ \t]+`;
const SENTENCE_END = /\n|(?<=[.!?;])[ \t]/u;
const REMOVES = /\b(?:rm|mv|delete|remove)\b/iu;
const GATES = /\b(?:missing|absent|present|exists?|create|touch|make)\b/iu;
const ONCE_EVER: ReadonlySet<string> = new Set(["told-no-flock"]);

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

interface Marker {
  readonly name: string;
  readonly at: string;
}

function followed(text: string): string {
  return [...text.matchAll(IN_STATE)].reduce((spelled, { groups }) => {
    const use = new RegExp(String.raw`\$\{?${groups?.["variable"] ?? ""}\b\}?`, "gu");

    return spelled.replaceAll(use, () => groups?.["value"] ?? "");
  }, text);
}

function valuesIn(text: string, variable: string, index: number): ReadonlyArray<string> {
  const name = functionAround(text, index);
  const before = text.slice(0, index);
  const listed = [
    ...before.matchAll(
      new RegExp(String.raw`\bfor[ \t]+${variable}[ \t]+in[ \t]+(?<words>[^;\n]+)`, "gu"),
    ),
  ].at(-1);

  if (name === null) return listed?.groups?.["words"]?.trim().split(/\s+/u) ?? [];

  const body = before.slice(before.lastIndexOf(`${name}()`));

  if (listed !== undefined && body.includes(listed[0])) {
    return listed.groups?.["words"]?.trim().split(/\s+/u) ?? [];
  }

  const position = new RegExp(String.raw`\b${variable}="?\$\{?(?<position>\d)`, "u").exec(body)
    ?.groups?.["position"];

  return position === undefined
    ? []
    : argumentsOf(text, name).map(([, words]) => words[Number(position) - 1] ?? "");
}

function namesOf(text: string, word: string, index: number): ReadonlyArray<string> {
  return [...word.matchAll(EXPANSION)].reduce<ReadonlyArray<string>>(
    (words, { 0: use, groups }) => {
      const values = valuesIn(text, groups?.["name"] ?? "", index);
      const known = values.length > 0 && values.every((value) => /^[\w-]+$/u.test(value));

      return known
        ? words.flatMap((each) => values.map((value) => each.replaceAll(use, () => value)))
        : words;
    },
    [word],
  );
}

function statesIn(word: string): ReadonlyArray<string> {
  return [...word.matchAll(STATE)].map(({ groups }) =>
    (groups?.["name"] ?? "").replaceAll(EXPANSION, "*"),
  );
}

function argumentsOf(
  text: string,
  command: string,
): ReadonlyArray<[number, ReadonlyArray<string>]> {
  const calls = new RegExp(String.raw`${COMMAND_AHEAD}${command}(?=[ \t])`, "gmu");

  return [...text.matchAll(calls)].map((call) => [
    call.index,
    wordsFrom(text, call.index + call[0].length),
  ]);
}

function testedWords(text: string): ReadonlyArray<[number, string]> {
  return [...text.matchAll(new RegExp(TEST_AHEAD, "gu"))].map((test) => [
    test.index,
    wordsFrom(text, test.index + test[0].length)[0] ?? "",
  ]);
}

function testedByCall(text: string): ReadonlyArray<[number, string]> {
  return testedWords(text).flatMap(([index, word]) => {
    const name = functionAround(text, index);
    const position = Number(VARIABLE.exec(word)?.groups?.["name"]);

    return name === null || Number.isNaN(position)
      ? []
      : argumentsOf(text, name).map(([at, words]): [number, string] => [
          at,
          words[position - 1] ?? "",
        ]);
  });
}

function sentenceAt(text: string, index: number, length: number) {
  return {
    before: text.slice(0, index).split(SENTENCE_END).at(-1) ?? "",
    after: text.slice(index + length).split(SENTENCE_END)[0] ?? "",
  };
}

function markersIn(source: ShellText) {
  const text = followed(source.joined);
  const marker = (index: number) => (name: string) => ({
    name,
    at: placeOf({ ...source, text }, index),
  });
  const namedBy = (index: number, word: string) =>
    namesOf(text, word, index).flatMap((each) => statesIn(each));
  const gates = [...testedWords(text), ...testedByCall(text)].flatMap(([index, word]) =>
    namedBy(index, word).map(marker(index)),
  );
  const removed = [
    ...argumentsOf(text, "rm"),
    ...argumentsOf(text, "mv").map(([index, words]): [number, ReadonlyArray<string>] => [
      index,
      words.slice(0, -1),
    ]),
  ].flatMap(([index, words]) => words.flatMap((word) => namedBy(index, word)));

  if (!source.path.endsWith(".md")) return { gates, removed };

  for (const found of text.matchAll(STATE)) {
    const { before, after } = sentenceAt(text, found.index, found[0].length);

    if (REMOVES.test(before)) removed.push(...statesIn(found[0]));
    else if (GATES.test(`${before} ${after}`.replaceAll(STATE, ""))) {
      gates.push(...statesIn(found[0]).map(marker(found.index)));
    }
  }

  return { gates, removed };
}

function covers(removal: string, name: string): boolean {
  const literal = removal
    .split("*")
    .map((part) => part.replaceAll(/[$()+.?[\\\]^{|}]/gu, String.raw`\$&`));

  return (
    removal === name ||
    (!removal.startsWith("*") && new RegExp(`^${literal.join(".*")}$`, "u").test(name))
  );
}

function latchedMarkers(sources: ReadonlyArray<ShellText>): Array<string> {
  const found = sources.map((source) => markersIn(source));
  const removed = found.flatMap((each) => each.removed);
  const latched: ReadonlyArray<Marker> = found
    .flatMap((each) => each.gates)
    .filter(({ name }) => !ONCE_EVER.has(name) && !removed.some((each) => covers(each, name)));

  return [
    ...new Set(
      latched.map(
        ({ name, at }) =>
          `${at}: state/${name} decides what happens next and nothing removes it, so what it silences stays silent for good. Remove it where its reason ends, or name it in ONCE_EVER when it is meant to stay.`,
      ),
    ),
  ];
}

const problems = [...texts.flatMap((source) => directDownloads(source)), ...latchedMarkers(texts)];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
