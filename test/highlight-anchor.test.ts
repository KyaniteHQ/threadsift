import assert from "node:assert/strict";

import { it } from "vitest";

import { anchorIn } from "../src/core/contract/highlight-anchor.ts";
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
