import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { queryOf } from "../web/src/base/filters.ts";
import type { Filters } from "../web/src/base/filters.ts";

const NONE: Filters = { view: null, q: "", source: null, topic: null, tag: null };

const requestOf = (query: string) => {
  const url = new URL(`/api/v1/items${query}`, "http://threadsift.test");

  return { path: url.pathname, params: Object.fromEntries(url.searchParams) };
};

describe("the library's search and filters ask the Item list the way the HTTP interface reads them", () => {
  it("sends only the filters that are set, and the cursor of the page after", () => {
    assert.deepEqual(requestOf(queryOf(NONE)), { path: "/api/v1/items", params: {} });
    assert.deepEqual(
      requestOf(
        queryOf({
          ...NONE,
          q: "online backup",
          source: "reddit",
          topic: "Databases",
          tag: null,
        }),
      ),
      {
        path: "/api/v1/items",
        params: { q: "online backup", source: "reddit", topic: "Databases" },
      },
    );
    assert.deepEqual(requestOf(queryOf({ ...NONE, tag: "sqlite" }, "1700000000000.42")), {
      path: "/api/v1/items",
      params: { tag: "sqlite", cursor: "1700000000000.42" },
    });
    assert.deepEqual(requestOf(queryOf(NONE, "1700000000000.42")), {
      path: "/api/v1/items",
      params: { cursor: "1700000000000.42" },
    });
    assert.deepEqual(requestOf(queryOf({ ...NONE, sort: "posted-newest" }, "posted.none.7")), {
      path: "/api/v1/items",
      params: { sort: "posted-newest", cursor: "posted.none.7" },
    });
  });
});
