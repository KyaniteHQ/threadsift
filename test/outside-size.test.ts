import assert from "node:assert/strict";
import { threadCpuUsage } from "node:process";

import { describe, it } from "vitest";

import { projectText } from "../src/core/contract/text-projection.ts";
import { readTitle } from "../src/core/kernel/article.ts";

const LARGE = 100_000;

const SMALL = LARGE / 10;

const LIMIT_MS = 3000;

const MARKDOWN_PIECES = [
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
  "]",
  "[a",
  "![",
  "<a",
  "www.a ",
];

const WRAPPERS = ["<g>", "<div>", "<ul><li>", "<table><tr><td>"];

function repeated(piece: string, length: number): string {
  return piece.repeat(Math.ceil(length / piece.length));
}

function assertCheap(read: (text: string) => void, textOf: (length: number) => string): void {
  for (const [length, limit] of [
    [SMALL, LIMIT_MS / 4],
    [LARGE, LIMIT_MS],
  ] as const) {
    const text = textOf(length);
    const before = threadCpuUsage();

    read(text);

    const { user, system } = threadCpuUsage(before);
    const cost = (user + system) / 1000;

    assert.ok(cost < limit, `${String(length)} characters took ${cost.toFixed(0)} ms`);
  }
}

describe("text of a stranger costs time in proportion to its size", () => {
  it.each(MARKDOWN_PIECES)("reads Markdown that repeats %j", (piece) => {
    assertCheap(
      (text) => {
        projectText(text);
      },
      (length) => repeated(piece, length),
    );
  });

  it.each(WRAPPERS)("reads the title of a page that nests %j", (wrapper) => {
    assertCheap(
      (text) => {
        readTitle(text);
      },
      (length) =>
        `<svg>${repeated(wrapper, length / 2)}${repeated("<title></title><a></a>", length / 2)}`,
    );
  });
});
