import assert from "node:assert/strict";

import { it } from "vitest";

import { loggable } from "../src/core/kernel/failure-log.ts";

it("keeps every address and query out of a log line", () => {
  const texts = [
    "GET https://example.com/a?token=b failed",
    "at -http://example.com/a",
    "at _http://example.com/a",
    "git+ssh://example.com/a refused",
    "path /a?token=b failed",
  ];

  assert.deepEqual(
    texts.map((text) => loggable(text)),
    [
      "GET (address) failed",
      "at (address)",
      "at _(address)",
      "(address) refused",
      "path /a failed",
    ],
  );
});
