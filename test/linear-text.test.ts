import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Visitor, parseSync } from "vite";
import type { ESTree } from "vite";
import { it, vi } from "vitest";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "..");

const TEXT_TYPES: ReadonlySet<string> = new Set([
  "TSStringKeyword",
  "TSNullKeyword",
  "TSUndefinedKeyword",
]);

const REPEATED = [" ", "\n", ".", "www.", "/", "&amp;", '"', "[", "*", "_", "`", "<b>"];

const SIZES = [10_000, 100_000];

const NOTICEABLE_MS = 30;

const LINEAR_GROWTH_MAX = 3;

const MEASUREMENTS = 5;

const PARSES_MARKDOWN = /from "remark-parse"/u;

type Reader = (text: string) => Promise<void> | void;

type Given = string | number | boolean;

const GIVEN: Readonly<Record<string, Given>> = {
  TSStringKeyword: "https://example.com/a/1",
  TSNumberKeyword: 10,
  TSBooleanKeyword: true,
};

interface Found {
  readonly name: string;
  readonly given: ReadonlyArray<Given>;
}

const ReaderSchema = z.custom<
  (text: string, ...given: ReadonlyArray<Given>) => Promise<void> | void
>((value) => typeof value === "function");

const shapesOf = (repeated: string): ReadonlyArray<(size: number) => string> => {
  const filled = (size: number) => repeated.repeat(size / repeated.length);

  return [
    (size) => `${filled(size)}!`,
    (size) => `https://${filled(size)}example.com/`,
    (size) => `https://example.com/${filled(size)}!`,
  ];
};

function spentMs(read: Reader, text: string): number {
  const start = process.threadCpuUsage();

  try {
    read(text);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
  }

  return process.threadCpuUsage(start).user / 1000;
}

function leastMs(read: Reader, text: string): number {
  return Math.min(...Array.from({ length: MEASUREMENTS }, () => spentMs(read, text)));
}

function growth(read: Reader, text: (size: number) => string): number {
  const size = SIZES.find((each) => spentMs(read, text(each)) >= NOTICEABLE_MS);

  return size === undefined ? 1 : leastMs(read, text(size)) / leastMs(read, text(size / 2));
}

function typeOf(parameter: ESTree.ParamPattern | undefined) {
  return parameter?.type === "Identifier" ? parameter.typeAnnotation?.typeAnnotation : null;
}

const isLeftOut = (parameter: ESTree.ParamPattern) =>
  parameter.type === "AssignmentPattern" || ("optional" in parameter && parameter.optional);

function givenAfterText([
  first,
  ...others
]: ReadonlyArray<ESTree.ParamPattern>): ReadonlyArray<Given> | null {
  const type = typeOf(first);
  const parts = type?.type === "TSUnionType" ? type.types : [type];

  if (
    !parts.some((part) => part?.type === "TSStringKeyword") ||
    !parts.every((part) => part !== null && part !== undefined && TEXT_TYPES.has(part.type))
  ) {
    return null;
  }

  const given: Array<Given> = [];

  for (const other of others) {
    if (isLeftOut(other)) break;

    const value = GIVEN[typeOf(other)?.type ?? ""];

    if (value === undefined) return null;

    given.push(value);
  }

  return given;
}

function textReadersOf(path: string, source: string): ReadonlyArray<Found> {
  const found: Array<Found> = [];

  const add = (name: string, parameters: ReadonlyArray<ESTree.ParamPattern>) => {
    const given = givenAfterText(parameters);

    if (given !== null) found.push({ name, given });
  };

  new Visitor({
    ExportNamedDeclaration({ declaration }) {
      if (declaration?.type === "FunctionDeclaration") {
        if (declaration.id !== null) add(declaration.id.name, declaration.params);
      } else if (declaration?.type === "VariableDeclaration") {
        for (const { id, init } of declaration.declarations) {
          const isFunction =
            init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression";

          if (isFunction && id.type === "Identifier") add(id.name, init.params);
        }
      }
    },
  }).visit(parseSync(path, source).program);

  return found;
}

it("finds the exported readers of one text in each form of a function", () => {
  const source = `
    export function first(text: string): string { return text; }
    export const second = (text: string | null) => text;
    export const third = function (text: string, max = 3) { return text; };
    export const count = (size: number) => size;
    export function both(text: string, max: number, last?: string) { return text; }
    export function held(text: string, options: object) { return text; }
    const hidden = (text: string) => text;`;

  assert.deepEqual(textReadersOf("a.ts", source), [
    { name: "first", given: [] },
    { name: "second", given: [] },
    { name: "third", given: [] },
    { name: "both", given: [10] },
  ]);
});

type Named = readonly [name: string, read: Reader];

async function readersIn(
  pattern: string | ReadonlyArray<string>,
  isTaken: (source: string) => boolean = () => true,
): Promise<ReadonlyArray<Named>> {
  const paths = globSync([pattern].flat(), { cwd: ROOT });

  return (await Promise.all(paths.map((path) => readersOf(path, isTaken)))).flat();
}

async function readersOf(
  path: string,
  isTaken: (source: string) => boolean,
): Promise<ReadonlyArray<Named>> {
  const source = readFileSync(join(ROOT, path), "utf8");
  const found = textReadersOf(path, source);

  if (found.length === 0 || !isTaken(source)) return [];

  const loaded = z
    .record(z.string(), z.unknown())
    .parse({ ...(await import(pathToFileURL(join(ROOT, path)).href)) });

  return found.map(({ name, given }) => {
    const reader = ReaderSchema.parse(loaded[name]);

    return [`${path} ${name}`, (text) => reader(text, ...given)];
  });
}

it("reads a text of twice the length in about twice the time, whatever it repeats", async () => {
  const readers = await readersIn(
    "src/core/contract/**/*.ts",
    (source) => !PARSES_MARKDOWN.test(source),
  );
  const texts = REPEATED.flatMap((repeated) => shapesOf(repeated));

  const slow = readers.flatMap(([name, read]) =>
    texts.flatMap((text) =>
      growth(read, text) >= LINEAR_GROWTH_MAX ? [`${name} on ${text(20)}`] : [],
    ),
  );

  assert.notEqual(readers.length, 0);
  assert.deepEqual(slow, []);
});

const REGEX_SOURCES = [
  "src/**/*.ts",
  "web/src/**/*.{ts,tsx}",
  "extension/{entrypoints,lib}/**/*.ts",
];

const STARTS = ["", "x", "https://", "[", "<"];

const MORE_REPEATED = ["a", "0", "-", "ab ", "](", "#", "|", "\\"];

const REGEX_SIZES = [4000, 8000] as const;

const REGEX_NOTICEABLE_MS = 5;

function regexesOf(path: string): ReadonlyArray<readonly [string, Reader]> {
  const source = readFileSync(join(ROOT, path), "utf8");
  const found: Array<readonly [string, Reader]> = [];

  new Visitor({
    Literal(node) {
      if (!("regex" in node)) return;

      const pattern = new RegExp(node.regex.pattern, node.regex.flags);
      const line = source.slice(0, node.start).split("\n").length;

      found.push([
        `${path}:${String(line)} ${node.raw ?? ""}`,
        (text) => void text.search(pattern),
      ]);
    },
  }).visit(parseSync(path, source).program);

  return found;
}

function repetitive(start: string, repeated: string) {
  const [short, long] = REGEX_SIZES.map(
    (size) => `${start}${repeated.repeat(size / repeated.length)}\u0001`,
  );

  return { short: short ?? "", long: long ?? "", shown: JSON.stringify(start + repeated) };
}

function isQuadratic(search: Reader, { short, long }: ReturnType<typeof repetitive>): boolean {
  return (
    spentMs(search, short) >= REGEX_NOTICEABLE_MS &&
    leastMs(search, long) >= LINEAR_GROWTH_MAX * leastMs(search, short)
  );
}

it("searches a repetitive text with each regex in linear time", () => {
  const regexes = globSync(REGEX_SOURCES, { cwd: ROOT }).flatMap((path) => regexesOf(path));
  const texts = STARTS.flatMap((start) =>
    [...REPEATED, ...MORE_REPEATED].map((repeated) => repetitive(start, repeated)),
  );

  const slow = regexes.flatMap(([name, search]) => {
    const text = texts.find((made) => isQuadratic(search, made));

    return text === undefined
      ? []
      : [
          `${name} on repeated ${text.shown}: start a trailing run with a lookbehind, as in (?<!-)-+$`,
        ];
  });

  assert.notEqual(regexes.length, 0);
  assert.deepEqual(slow, []);
});

const SMALL = { length: 10_000, noticeableMs: 1000 };

const LARGE = { length: 100_000, noticeableMs: 3000 };

const PARTS = 10;

const PIECES = [
  "w w\n",
  "- a b\n",
  "[a]: b\n",
  "|a|\n",
  "> ",
  "+ ",
  "1. ",
  "*a* ",
  "**a* ",
  "~a~",
  "`",
  "]",
  "[a",
  "![",
  "<a",
  "www.a ",
  "<g>",
  "<div>",
  "a",
  " ",
  "\n",
  "\\",
  "/",
  "a=b&",
  "[",
];

type TextOf = (length: number) => string;

const repeating =
  (piece: string): TextOf =>
  (length) =>
    piece.repeat(Math.ceil(length / piece.length));

const SHAPES: ReadonlyMap<string, TextOf> = new Map([
  ...PIECES.map((piece) => [JSON.stringify(piece), repeating(piece)] as const),
  ...["<g>", "<div>"].map(
    (wrapper) =>
      [
        `titles inside ${wrapper}`,
        (length: number) =>
          `<svg>${repeating(wrapper)(2 * length)}${repeating("<title></title>")(2 * length)}`,
      ] as const,
  ),
]);

async function costOf([name, read]: Named, text: string): Promise<number> {
  const before = process.threadCpuUsage();

  try {
    await read(text);
  } catch (error) {
    if (error instanceof RangeError && error.message.includes("call stack")) {
      throw new Error(`${name} calls itself too deep`, { cause: error });
    }
  }

  const { user, system } = process.threadCpuUsage(before);

  return (user + system) / 1000;
}

async function leastCostOf(reader: Named, text: string): Promise<number> {
  const costs: Array<number> = [];

  for (let at = 0; at < MEASUREMENTS; at += 1) costs.push(await costOf(reader, text));

  return Math.min(...costs);
}

async function growthOf(reader: Named, textOf: TextOf, length: number): Promise<number> {
  const part = await leastCostOf(reader, textOf(length / PARTS));

  return (await leastCostOf(reader, textOf(length))) / part;
}

interface Cost {
  readonly reader: Named;
  readonly cost: number;
}

async function costsOf(readers: ReadonlyArray<Named>, text: string): Promise<ReadonlyArray<Cost>> {
  const costs: Array<Cost> = [];

  for (const reader of readers) costs.push({ reader, cost: await costOf(reader, text) });

  return costs;
}

async function outgrowingOf(
  costs: ReadonlyArray<Cost>,
  textOf: TextOf,
  { length, noticeableMs }: Readonly<typeof SMALL>,
): Promise<ReadonlyArray<string>> {
  const outgrowing: Array<string> = [];

  for (const { reader, cost } of costs) {
    if (cost < noticeableMs) continue;

    const grown = await growthOf(reader, textOf, length);

    if (grown >= LINEAR_GROWTH_MAX * PARTS) {
      outgrowing.push(
        `${reader[0]}: ${String(length)} characters cost ${grown.toFixed(0)} times as much as a tenth of them`,
      );
    }
  }

  return outgrowing;
}

const SERVER_READERS = await readersIn(["src/{core,http}/**/*.ts", "src/features/**/*.ts"]);

it("finds the functions that read a page or a post", () => {
  const names = new Set(SERVER_READERS.map(([name]) => name.split(" ").at(-1)));

  assert.deepEqual(
    ["markdownTree", "metaRefreshTarget", "projectText", "readArticle", "readTitle"].filter(
      (name) => !names.has(name),
    ),
    [],
  );
});

it.each(Array.from(SHAPES))(
  "no server function outgrows its text or runs out of stack on a text of %s",
  async (_shape, textOf) => {
    vi.spyOn(console, "error").mockReturnValue();

    const small = await costsOf(SERVER_READERS, textOf(SMALL.length));

    assert.deepEqual(await outgrowingOf(small, textOf, SMALL), []);

    const slowest = small.toSorted((one, other) => other.cost - one.cost).slice(0, 1);
    const large = await costsOf(
      slowest.map(({ reader }) => reader),
      textOf(LARGE.length),
    );

    assert.equal(large.length, 1);
    assert.deepEqual(await outgrowingOf(large, textOf, LARGE), []);
  },
);
