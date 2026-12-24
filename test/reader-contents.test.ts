import assert from "node:assert/strict";
import { it } from "node:test";

import type { ContentsEntry } from "../web/src/reader-sections.ts";
import { needsColumn } from "../web/src/reader-sections.ts";

function chapters(count: number, depth = 1): ReadonlyArray<ContentsEntry> {
  return Array.from({ length: count }, (_, index) => ({
    kind: "heading",
    index,
    depth,
    title: `Part ${String(index)}`,
  }));
}

it("keeps up to 7 entries in a row and gives 8 a line each", () => {
  assert.equal(needsColumn(chapters(7)), false);
  assert.equal(needsColumn(chapters(8)), true);
});

it("gives every entry its line as soon as one stands under another", () => {
  assert.equal(needsColumn([...chapters(2), ...chapters(1, 2)]), true);
});
