import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SHELL_TEXTS = "bot/**/*.{sh,md}";
const RUN_UNSEEN = /\b(?:curl|wget)\b[^\n;|]*(?:\|[ \t]*(?:sudo[ \t]+)?(?:tar|bash|sh|zsh)\b)/gmu;
const REDIRECT = /(?<!(?:^|[\s;(])(?::|exec)\s*)(?<![>&\d<=-])>(?![>&(=])(?=\s*["$~\w./])/gmu;
const COMMAND = /(?<name>curl|wget|cp|install|tee|dd)(?=[ \t])/u;
const SUFFIXED = /\.(?:part|tmp|new|join)$/u;
const INSTALLED = /^(?:\$HERE|~\/threadsift|\$\{?HOME\}?\/threadsift)(?:\/|$)/u;
const OUTPUT_OPTION = /^(?:-[A-Za-z]*[oO]|--output|--output-document)$/u;
const FILE_NAME = /(?<path>[\w~./<>*-]*[\w>*]\.(?:txt|json))\b/gu;
const GUIDES = /\/(?:skills|routines)\//u;
const FUNCTION = /(?<![\w$-])(?<name>\w+)\(\)\s*[({]/gu;
const COMMAND_AHEAD = String.raw`(?<=(?:^|[;&|({!]|\b(?:then|do|else|if|while|until))[ \t]*)`;
const VARIABLE = /^\$\{?(?<name>\w+)\}?(?<rest>\/|$)/u;
const POSITIONAL = /^\d+$/u;
const STATE = /(?:~\/threadsift|\$HERE)\/state\/(?<name>[\w-]+)/gu;
const MAKES = /\b(?:create|touch|write|make|record|leave|add)\b/iu;
const SENTENCE = /\n|[.;:!?] |&&|\|\|/u;
const REMOVES = /\b(?:rm|delete|remove|mv)\b/iu;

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

function expanded(text: string, target: string, index: number, depth = 0): string {
  const { name = "", rest = "" } = VARIABLE.exec(target)?.groups ?? {};

  if (name === "" || name === "HERE" || name === "HOME" || depth > 3) return target;

  const { value, at } = assignedTo(text, name, index);

  return value === ""
    ? target
    : `${expanded(text, value, at, depth + 1)}${target.slice(target.length - rest.length)}`;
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

interface Write {
  readonly index: number;
  readonly by: string;
  readonly target: string;
}

function targetsOf(name: string, words: ReadonlyArray<string>): ReadonlyArray<string> {
  const plain = words.filter((word) => !word.startsWith("-") && !/^\d*[<>]/u.test(word));

  switch (name) {
    case "curl":
    case "wget":
      return words.flatMap((word, place) => {
        if (word === "--remote-name" || (name === "curl" && /^-[A-Za-z]*O$/u.test(word))) {
          return ["."];
        }

        if (word.startsWith("--output=")) return [word.slice("--output=".length)];

        return OUTPUT_OPTION.test(word) || word === ">" ? (words[place + 1] ?? []) : [];
      });
    case "dd":
      return words.flatMap((word) => (word.startsWith("of=") ? [word.slice("of=".length)] : []));
    case "tee":
      return plain;
    default:
      return plain.length > 1 ? plain.slice(-1) : [];
  }
}

function writesIn({ joined }: ShellText): ReadonlyArray<Write> {
  const commands = [
    ...joined.matchAll(new RegExp(`${COMMAND_AHEAD}${COMMAND.source}`, "gmu")),
  ].flatMap(({ index, groups }) => {
    const by = groups?.["name"] ?? "";

    return targetsOf(by, wordsFrom(joined, index + by.length)).map((target) => ({
      index,
      by,
      target,
    }));
  });
  const redirects = [...joined.matchAll(REDIRECT)].flatMap(({ index }) =>
    wordsFrom(joined, index + 1)
      .slice(0, 1)
      .map((target) => ({ index, by: ">", target })),
  );

  return [...commands, ...redirects].filter(({ target }) => !target.startsWith("/dev/"));
}

function isSafe({ joined }: ShellText, { index, target }: Write): boolean {
  if (isPrivate(joined, target, index)) return true;

  if (/^[$~/]/u.test(target)) return false;

  const line = joined.slice(joined.lastIndexOf("\n\n", index) + 1, index);
  const moved = [...line.matchAll(new RegExp(`${COMMAND_AHEAD}cd(?=[ \\t])`, "gmu"))].at(-1);

  return (
    moved !== undefined &&
    isPrivate(joined, wordsFrom(line, moved.index + "cd".length)[0] ?? "", index)
  );
}

function isOwnName(text: string, target: string): boolean {
  if (/\$\$|\$\{?BASHPID|<hex/u.test(target)) return true;

  return [...target.matchAll(/\$\{?(?<name>[A-Za-z_]\w*)/gu)].some(({ groups }) =>
    new RegExp(
      String.raw`\[\[ "\$${groups?.["name"] ?? ""}" =~ (?:\$NAME|\^\[0-9a-f\]\{32\})`,
      "u",
    ).test(text),
  );
}

function sharedNames(source: ShellText): Array<string> {
  return writesIn(source).flatMap((write) => {
    const target = expanded(source.joined, write.target, write.index);
    const shared = INSTALLED.test(target) || SUFFIXED.test(target);

    return write.by === "curl" ||
      write.by === "wget" ||
      !shared ||
      isSafe(source, write) ||
      isOwnName(source.joined, target)
      ? []
      : [
          `${placeOf(source, write.index)}: two runs at once write ${write.target} over each other, and a stopped one leaves half of it. Write to a name that mktemp made in the same folder, then move it into place (part_of, stored_file).`,
        ];
  });
}

const scripts = texts.flatMap(({ path, text }) => (path.endsWith(".sh") ? [text] : [])).join("\n");

function madeUpNames(source: ShellText): Array<string> {
  if (!GUIDES.test(source.path)) return [];

  return [...source.text.matchAll(FILE_NAME)].flatMap(({ index, groups }) => {
    const path = groups?.["path"] ?? "";
    const name = path.slice(path.lastIndexOf("/") + 1);

    return name.includes("<hex") || scripts.includes(name)
      ? []
      : [
          `${placeOf(source, index)}: two runs of the Bot can choose the name ${name} at once and overwrite each other's file. Name the file with the hex of a fresh mark, such as link-<hex1>.txt.`,
        ];
  });
}

function directDownloads(source: ShellText): Array<string> {
  const written = writesIn(source).flatMap((write) =>
    (write.by !== "curl" && write.by !== "wget") || isSafe(source, write)
      ? []
      : [{ index: write.index, does: `${write.by} writes ${write.target}` }],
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

interface Mention {
  readonly name: string;
  readonly index: number;
  readonly made: boolean;
  readonly removed: boolean;
}

function mentionsIn({ text }: ShellText): ReadonlyArray<Mention> {
  return [...text.matchAll(STATE)].map(({ 0: found, index, groups }) => {
    const before = text.slice(0, index).split(SENTENCE).at(-1) ?? "";
    const after = text.slice(index + found.length).split(SENTENCE)[0] ?? "";

    return {
      name: groups?.["name"] ?? "",
      index,
      made: MAKES.test(before) || /\b(?:create|touch|make|write) it\b/iu.test(after),
      removed: REMOVES.test(before),
    };
  });
}

const removed = new Set(
  texts.flatMap((source) =>
    mentionsIn(source).flatMap((mention) => (mention.removed ? [mention.name] : [])),
  ),
);

function lastingMarkers(source: ShellText): Array<string> {
  if (!source.path.endsWith(".md")) return [];

  return mentionsIn(source).flatMap(({ name, index, made }) =>
    !made || removed.has(name)
      ? []
      : [
          `${placeOf(source, index)}: nothing removes state/${name}, so the bot alerts the owner once and never again. Add the step that runs rm -f on it when the cause is gone.`,
        ],
  );
}

const problems = [sharedNames, madeUpNames, directDownloads, lastingMarkers].flatMap((check) =>
  texts.flatMap((source) => check(source)),
);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
