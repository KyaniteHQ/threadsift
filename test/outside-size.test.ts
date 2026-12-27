import assert from "node:assert/strict";
import { threadCpuUsage } from "node:process";

import { beforeEach, it, vi } from "vitest";
import { z } from "zod";

const SMALL = 10_000;

const LARGE = 100_000;

const SMALL_LIMIT_MS = 1000;

const LARGE_LIMIT_MS = 3000;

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

const SOURCES = import.meta.glob<string>(
  ["../src/{core,http}/**/*.ts", "../src/features/**/*.ts"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const MODULES = import.meta.glob(["../src/{core,http}/**/*.ts", "../src/features/**/*.ts"]);

const EXPORTED = /^export (?:async )?function (\w+)(?:<[^(]*>)?\(\s*(\w+: string\b[^()]*)\)/gmu;

const GIVEN = {
  string: "https://example.com/a/1",
  number: 10,
  boolean: true,
};

type Given = string | number | boolean;

const ReaderSchema = z.custom<(...given: ReadonlyArray<Given>) => Promise<void> | void>(
  (value) => typeof value === "function",
);

interface Reader {
  readonly name: string;
  readonly read: (text: string) => Promise<void> | void;
}

function givenAfterText(parameters: string): ReadonlyArray<Given> | null {
  const given: Array<Given> = [];

  for (const parameter of parameters.split(",").slice(1)) {
    const [name = "", type = ""] = parameter.split(":").map((part) => part.trim());

    if (name === "" || name.endsWith("?") || parameter.includes("=")) break;

    if (type !== "string" && type !== "number" && type !== "boolean") return null;

    given.push(GIVEN[type]);
  }

  return given;
}

async function readersOf(file: string, source: string): Promise<ReadonlyArray<Reader>> {
  const found = Array.from(source.matchAll(EXPORTED), ([, name = "", parameters = ""]) => ({
    name,
    given: givenAfterText(parameters),
  }));

  if (found.length === 0) return [];

  const module = z.looseObject({}).parse(await MODULES[file]?.());

  return found.flatMap(({ name, given }) => {
    if (given === null) return [];

    const reader = ReaderSchema.parse(module[name]);

    return [{ name, read: (text) => reader(text, ...given) }];
  });
}

async function costOf({ name, read }: Reader, text: string): Promise<number> {
  const before = threadCpuUsage();

  try {
    await read(text);
  } catch (error) {
    if (error instanceof RangeError && error.message.includes("call stack")) {
      throw new Error(`${name} calls itself too deep`, { cause: error });
    }
  }

  const { user, system } = threadCpuUsage(before);

  return (user + system) / 1000;
}

const READERS = (
  await Promise.all(Object.entries(SOURCES).map(([file, source]) => readersOf(file, source)))
).flat();

beforeEach(() => {
  vi.spyOn(console, "error").mockReturnValue();
});

it("finds the functions that read a text", () => {
  const names = new Set(READERS.map(({ name }) => name));

  assert.deepEqual(
    ["markdownTree", "metaRefreshTarget", "projectText", "readArticle", "readTitle"].filter(
      (name) => !names.has(name),
    ),
    [],
  );
});

it.each(Array.from(SHAPES))(
  "no function that takes a text is slow for a stranger's text of %s",
  async (_shape, textOf) => {
    const small = textOf(SMALL);
    let slowest: { readonly reader: Reader; readonly cost: number } | null = null;

    for (const reader of READERS) {
      const cost = await costOf(reader, small);

      assert.ok(
        cost < SMALL_LIMIT_MS,
        `${reader.name}: ${String(small.length)} characters took ${cost.toFixed(0)} ms`,
      );

      if (slowest === null || cost > slowest.cost) slowest = { reader, cost };
    }

    assert.ok(slowest !== null);

    const large = textOf(LARGE);
    const cost = await costOf(slowest.reader, large);

    assert.ok(
      cost < LARGE_LIMIT_MS,
      `${slowest.reader.name}: ${String(large.length)} characters took ${cost.toFixed(0)} ms`,
    );
  },
);
