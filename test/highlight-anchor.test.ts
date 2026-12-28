import assert from "node:assert/strict";

import { it } from "vitest";

import { anchorIn, selectorAt, selectorHolds } from "../src/core/contract/highlight-anchor.ts";
import { selectorIn } from "./highlight-selector.ts";

const PASSAGE = "check the copy";

it("finds a passage again at its place counted in whole characters, also after emoji", () => {
  const selector = selectorIn(`First ${PASSAGE}.`, PASSAGE);

  assert.deepEqual(anchorIn(`😀😀 Then ${PASSAGE}.`, selector), { status: "attached", start: 8 });
  assert.deepEqual(anchorIn(`😀 ${PASSAGE}. First ${PASSAGE}.`, selector), {
    status: "attached",
    start: 24,
  });
  assert.deepEqual(anchorIn("Other words.", selector), { status: "gone" });
});

it("tells two places of a passage apart that overlap", () => {
  assert.deepEqual(anchorIn("hahaha", { exact: "haha", prefix: "ha", suffix: "", hint: 2 }), {
    status: "attached",
    start: 2,
  });
});

const LETTERS = ["a", "A", " ", "\n", "e\u0301", "\u{1F600}"];

const BLOCKS = [
  ...LETTERS,
  ...LETTERS.flatMap((first) => LETTERS.map((second) => first + second)),
  ...["a", "b", "\u{1F600}"].flatMap((first) =>
    ["a", "b", "\u{1F600}"].flatMap((second) => ["a", "b"].map((third) => first + second + third)),
  ),
];

function misplaced(text: string, start: number, length: number): boolean {
  const selector = selectorAt(text, start, length);

  if (selector === null) return false;

  const found = anchorIn(text, selector);

  return (
    !selectorHolds(text, selector, start) || found.status !== "attached" || found.start !== start
  );
}

it("keeps every passage of an unchanged text in its place, also where the text repeats itself", () => {
  const moved = BLOCKS.flatMap((block) => {
    const text = block.repeat(40);
    const points = Array.from(text).length;

    return [0, 1, 33, 40, points - 36, points - 5].flatMap((start) =>
      [1, 2, 5].flatMap((length) =>
        misplaced(text, start, length)
          ? [`${JSON.stringify(block)} repeated, ${length} at ${start}`]
          : [],
      ),
    );
  });

  assert.deepEqual(moved.slice(0, 8), []);
});
