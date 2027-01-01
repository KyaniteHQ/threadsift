import assert from "node:assert/strict";

import { it } from "vitest";

import type { Hidden } from "../web/src/store/deletions.ts";
import { withoutHidden } from "../web/src/store/list-state.ts";
import { COUNTS, itemOf, ready } from "./list-fixtures.ts";

const ITEMS = [itemOf(1, 3), itemOf(2, 2), itemOf(3, 1)];

function shownAs(hiding: Hidden) {
  const list = withoutHidden(ready(ITEMS, null), hiding);

  assert.ok(list.status === "ready");

  return {
    rows: list.items.map(({ id }) => id),
    readable: list.known.map(({ id }) => id),
    undrawn: list.undrawn,
  };
}

it("keeps the row of a delete that waits, and nobody can open it", () => {
  assert.deepEqual(shownAs(new Map([[2, "waiting"]])), {
    rows: [1, 2, 3],
    readable: [1, 3],
    undrawn: [],
  });
});

it("takes the row away once the delete is sent", () => {
  assert.deepEqual(
    shownAs(
      new Map([
        [1, "gone"],
        [2, "sending"],
      ]),
    ),
    { rows: [3], readable: [3], undrawn: [] },
  );
});

it("does not call the library empty while the last deletes run", () => {
  assert.equal(COUNTS.total, ITEMS.length);
  assert.deepEqual(
    shownAs(
      new Map([
        [1, "sending"],
        [2, "sending"],
        [3, "sending"],
      ]),
    ),
    { rows: [1, 2, 3], readable: [], undrawn: [1, 2, 3] },
  );
});
