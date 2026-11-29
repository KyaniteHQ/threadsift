import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test } from "vitest";

test("decisions-and-evidence.md contains Paddle approval with a date", () => {
  const filePath = resolve(__dirname, "..", "docs", "architecture", "decisions-and-evidence.md");
  const content = readFileSync(filePath, "utf-8");

  expect(content).toContain("Processor: Paddle");
  // Simple check that a date in ISO format is present
  expect(content).toMatch(/\d{4}-\d{2}-\d{2}/);
});