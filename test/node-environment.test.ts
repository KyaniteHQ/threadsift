import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, it } from "vitest";

import { nodeEnvironment } from "../src/targets/node/environment.ts";

const TARGETS = join(import.meta.dirname, "../src/targets");

const allEmpty = Object.fromEntries(
  readdirSync(TARGETS, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    .flatMap(
      (path) => readFileSync(join(TARGETS, path), "utf8").match(/\b[A-Z][A-Z0-9_]+\b/gu) ?? [],
    )
    .map((name) => [name, ""]),
);

describe("the container reads operator settings at startup", () => {
  it("treats empty settings as unset and refuses short operator codes", () => {
    assert.ok("PORT" in allEmpty && "SETUP_CODE" in allEmpty);
    assert.deepEqual(nodeEnvironment(allEmpty), nodeEnvironment({}));
    assert.throws(() => nodeEnvironment({ SETUP_CODE: "s".repeat(31) }), {
      message: "SETUP_CODE must be at least 32 characters",
    });
    assert.throws(() => nodeEnvironment({ OWNER_RESET_CODE: "r".repeat(31) }), {
      message: "OWNER_RESET_CODE must be at least 32 characters",
    });
  });
});
