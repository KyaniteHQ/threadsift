import assert from "node:assert/strict";

import { it } from "vitest";

import { listPath } from "../web/src/store/api.ts";

const requestOf = (path: string) => {
  const url = new URL(path, "http://threadsift.test");

  return { path: url.pathname, params: Object.fromEntries(url.searchParams) };
};

it("the library asks the Item list for new Items first, with only the filters that are set and the cursor of the page after", () => {
  const path = "/api/v1/items";
  const sort = "new-first";

  assert.deepEqual(requestOf(listPath({ q: "", topic: null })), { path, params: { sort } });
  assert.deepEqual(requestOf(listPath({ q: "online backup", topic: "Databases" })), {
    path,
    params: { q: "online backup", topic: "Databases", sort },
  });
  assert.deepEqual(requestOf(listPath({ q: "", topic: "Databases" }, "new.1700000000000.42")), {
    path,
    params: { topic: "Databases", sort, cursor: "new.1700000000000.42" },
  });
});
