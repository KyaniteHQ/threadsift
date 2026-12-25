import assert from "node:assert/strict";

import { it } from "vitest";

import { importCycles } from "../tools/import-cycles.ts";

it("finds a cycle through value, type, side-effect and dynamic imports, and none in a chain", () => {
  const chain = new Map([
    ["src/a.ts", 'import { b } from "./b.ts";'],
    ["src/b.ts", 'import type { C } from "./deep/c.ts";'],
    ["src/deep/c.ts", 'import "./d.ts";'],
    ["src/deep/d.ts", ""],
  ]);
  const closed = new Map(chain).set("src/deep/d.ts", 'await import("../a.ts");');

  const extension = new Map([
    ["extension/lib/save.ts", 'export { saved } from "@/lib/state.ts";'],
    ["extension/lib/state.ts", "import { save } from './save.ts';"],
  ]);

  assert.deepEqual(importCycles(extension), [
    ["extension/lib/save.ts", "extension/lib/state.ts", "extension/lib/save.ts"],
  ]);
  assert.deepEqual(importCycles(chain), []);
  assert.deepEqual(importCycles(closed), [
    ["src/a.ts", "src/b.ts", "src/deep/c.ts", "src/deep/d.ts", "src/a.ts"],
  ]);
});
