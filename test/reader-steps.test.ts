import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { queryOf } from "../web/src/base/filters.ts";
import { NO_READING, readingAfter, stepsOf, survivorOf } from "../web/src/store/reading-order.ts";
import { NO_SEARCH, itemOf, ready } from "./list-fixtures.ts";

const LIST = ready([itemOf(5, 500), itemOf(4, 400), itemOf(3, 300)], null);

describe("the Items before and after the open one", () => {
  const query = queryOf(NO_SEARCH);
  const reading = readingAfter(NO_READING, { openId: 5, back: `/${query}`, query }, LIST);

  it("are its neighbours in the list, and none past either end", () => {
    assert.deepEqual(stepsOf(reading, LIST, 5), { previous: null, next: 4 });
    assert.deepEqual(stepsOf(reading, LIST, 4), { previous: 5, next: 3 });
    assert.deepEqual(stepsOf(reading, LIST, 3), { previous: 4, next: null });
  });

  it("take its place when it is deleted, the next one first", () => {
    assert.equal(survivorOf(reading, LIST, 4), 3);
    assert.equal(survivorOf(reading, LIST, 3), 4);
  });
});
