import assert from "node:assert/strict";

import { it } from "vitest";

import { survivorOf } from "../web/src/store/reading-order.ts";
import { itemOf, ready } from "./list-fixtures.ts";

it("the Item below a deleted one takes the focus, or the one above at the end of the list", () => {
  const list = ready([itemOf(5, 500), itemOf(4, 400), itemOf(3, 300)], null);

  assert.equal(survivorOf(list, 4), 3);
  assert.equal(survivorOf(list, 3), 4);
});
