import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { ListQuery } from "../web/src/base/filters.ts";
import { drawnRows, newerCopy, standingStill, withCopy } from "../web/src/store/list-state.ts";
import type { Ready } from "../web/src/store/list-state.ts";
import { NO_SEARCH, idsOf, itemOf, ready, readyOf } from "./list-fixtures.ts";

const TO_READ: ListQuery = { ...NO_SEARCH, view: "to-read" };
const STARTED: ListQuery = { ...NO_SEARCH, view: "started" };

const UNREAD = itemOf(5, 500);
const HALF = { ...UNREAD, readingProgress: 50 };
const READ = { ...HALF, revision: 1, readToEnd: true };
const OTHER = itemOf(4, 400);

const drawnIds = (list: Readonly<Ready>) => drawnRows(list).map(({ id }) => id);

describe("one rule decides which copy of an Item the tab keeps", () => {
  it("takes the higher Item revision, whoever brings it", () => {
    for (const origin of ["read", "outdated-read", "write"] as const) {
      assert.equal(newerCopy(HALF, READ, origin), READ);
      assert.equal(newerCopy(READ, HALF, origin), READ);
    }
  });
});

describe("a View draws the loaded rows that fit it and those that stand still", () => {
  it("drops a row that no longer fits, but keeps its place for a row whose dot was pressed here", () => {
    const list = ready([UNREAD, OTHER], null, TO_READ);
    const marked = readyOf(withCopy(list, READ, "write"));
    const pressed = readyOf(withCopy(standingStill(list, 5), READ, "write"));

    assert.deepEqual(drawnIds(marked), [4]);
    assert.deepEqual(drawnIds(pressed), [5, 4]);
    assert.deepEqual(idsOf(marked), [5, 4]);
    assert.deepEqual(
      drawnIds(readyOf(withCopy(ready([UNREAD], null, STARTED), HALF, "write"))),
      [5],
    );
  });
});
