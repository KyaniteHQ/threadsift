import assert from "node:assert/strict";
import { it } from "node:test";

import { shownOverview } from "../web/src/overview-citations.ts";

it("shows an Item that supports several sentences in a row once, after the last of them", () => {
  assert.deepEqual(shownOverview("One [7]\nTwo [7]\nThree [7]"), ["One ", "Two ", "Three [7]"]);
  assert.deepEqual(shownOverview("One [7]. Two [7].\nThree [7]."), ["One . Two .", "Three [7]."]);
  assert.deepEqual(shownOverview("One [7][8]\nTwo [8][9]\nThree [9]"), [
    "One [7]",
    "Two [8]",
    "Three [9]",
  ]);
});

it("shows an Item again when a sentence without it stands between", () => {
  assert.deepEqual(shownOverview("One [7]\nTwo [8]\nThree [7]"), [
    "One [7]",
    "Two [8]",
    "Three [7]",
  ]);
  assert.deepEqual(shownOverview("One [7]\nTwo\nThree [7]"), ["One [7]", "Two", "Three [7]"]);
});
