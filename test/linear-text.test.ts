import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { it } from "vitest";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "..");

const TEXT_READER =
  /export function (?<name>\w+)\(\s*\w+: string(?: \| (?:null|undefined))?,?\s*\)/gu;

const REPEATED = [" ", "\n", ".", "www.", "/", "&amp;", '"', "[", "*", "_", "`", "<b>"];

const SIZES = [10_000, 100_000];

const NOTICEABLE_MS = 30;

const LINEAR_GROWTH_MAX = 3;

const PARSES_MARKDOWN = /from "remark-parse"/u;

type Reader = (text: string) => void;

const ReaderSchema = z.custom<Reader>((value) => typeof value === "function");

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

function growth(read: Reader, text: (size: number) => string): number {
  for (const size of SIZES) {
    const whole = spentMs(read, text(size));

    if (whole >= NOTICEABLE_MS) return whole / spentMs(read, text(size / 2));
  }

  return 1;
}

async function readersOf(path: string): Promise<ReadonlyArray<readonly [string, Reader]>> {
  const source = readFileSync(join(ROOT, path), "utf8");
  const names = [...source.matchAll(TEXT_READER)].map(({ groups }) => groups?.["name"] ?? "");

  if (names.length === 0 || PARSES_MARKDOWN.test(source)) return [];

  const loaded = z
    .record(z.string(), z.unknown())
    .parse({ ...(await import(pathToFileURL(join(ROOT, path)).href)) });

  return names.map((name) => [`${path} ${name}`, ReaderSchema.parse(loaded[name])]);
}

const isSlow = (read: Reader, text: (size: number) => string) =>
  growth(read, text) >= LINEAR_GROWTH_MAX && growth(read, text) >= LINEAR_GROWTH_MAX;

it("reads a text of twice the length in about twice the time, whatever it repeats", async () => {
  const paths = globSync("src/core/contract/**/*.ts", { cwd: ROOT });
  const readers = (await Promise.all(paths.map((path) => readersOf(path)))).flat();
  const texts = REPEATED.flatMap((repeated) => shapesOf(repeated));

  const slow = readers.flatMap(([name, read]) =>
    texts.flatMap((text) => (isSlow(read, text) ? [`${name} on ${text(20)}`] : [])),
  );

  assert.notEqual(readers.length, 0);
  assert.deepEqual(slow, []);
});
