import { globSync, readFileSync } from "node:fs";

const SHEETS = [
  "web/src/**/*.css",
  "extension/entrypoints/**/*.css",
  "design/system/components.css",
];
const MARKUP = ["web/src/**/*.tsx", "extension/entrypoints/**/*.tsx"];

const DECLARATION = /(?<name>-{0,2}[a-z][\w-]*)\s*:\s*(?<value>[^;{}]+)(?=[;}])/gu;
const LENGTH = /(?<![\w.#-])-?(?<size>\d*\.?\d+)(?<unit>px|rem)\b/gu;
const ARBITRARY =
  /(?<![\w-])-?(?:[mp][trblxyse]?|gap(?:-[xy])?|text|rounded(?:-[a-z]+)?|inset(?:-[xy])?|top|right|bottom|left|start|end)-\[[^\]]*\d(?:px|rem)[^\]]*\]/gu;

const FROM_TOKEN: ReadonlyArray<readonly [kind: string, names: RegExp]> = [
  ["spacing", /^(?:margin|padding|scroll-margin|scroll-padding)(?:-|$)|(?:^|-)gap$|-pad$/u],
  ["position", /^(?:inset(?:-.+)?|top|right|bottom|left)$/u],
  ["font size", /^font(?:-size)?$/u],
  ["radius", /^border(?:-.+)?-radius$/u],
];
const SIZE = /^(?:min-|max-)?(?:width|height|inline-size|block-size)$|^flex-basis$/u;

const HAIRLINE_PX = 1;
const REM_PX = 16;

interface Found {
  readonly at: string;
  readonly sheet: string;
  readonly name: string;
  readonly value: string;
}

const root = new URL("../", import.meta.url);
const filesOf = (patterns: ReadonlyArray<string>) =>
  globSync([...patterns], { cwd: root }).toSorted();
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

function hasLiteral(value: string): boolean {
  return [...value.matchAll(LENGTH)].some(
    ({ groups }) =>
      Number(groups?.["size"]) * (groups?.["unit"] === "rem" ? REM_PX : 1) > HAIRLINE_PX,
  );
}

function literalsOf(sheet: string): Array<Found> {
  const css = read(sheet);

  return [...css.matchAll(DECLARATION)].flatMap(({ groups, index }) => {
    const value = (groups?.["value"] ?? "").trim().replaceAll(/\s+/gu, " ");

    return hasLiteral(value)
      ? [
          {
            at: `${sheet}:${String(lineAt(css, index))}`,
            sheet,
            name: groups?.["name"] ?? "",
            value,
          },
        ]
      : [];
  });
}

const literals = filesOf(SHEETS).flatMap((sheet) => literalsOf(sheet));
const sizes = literals.filter(({ name }) => SIZE.test(name));

const strays = literals.flatMap(({ at, name, value }) => {
  const kind = FROM_TOKEN.find(([, names]) => names.test(name))?.[0];

  return kind === undefined ? [] : [`${at}: ${name}: ${value} is a literal ${kind}`];
});

const shared = sizes.flatMap(({ at, sheet, name, value }) => {
  const other = sizes.find(
    (size) => size.sheet !== sheet && size.name === name && size.value === value,
  );

  return other === undefined ? [] : [`${at}: ${name}: ${value} repeats ${other.at}`];
});

const markup = filesOf(MARKUP).flatMap((path) => {
  const text = read(path);

  return [...text.matchAll(ARBITRARY)].map(
    (match) => `${path}:${String(lineAt(text, match.index))}: ${match[0]} is an arbitrary value`,
  );
});

const problems = [...strays, ...shared, ...markup];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Lengths: spacing, positions, font sizes and radii of ${String(filesOf(SHEETS).length)} stylesheets and ${String(filesOf(MARKUP).length)} components come from tokens, and no two stylesheets repeat a literal size\n`,
);
