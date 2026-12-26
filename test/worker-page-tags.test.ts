import assert from "node:assert/strict";

import { it } from "vitest";

import { workerPageReader } from "../src/targets/worker/page-reader.ts";

const TAGS_READ = 60_000;

it("a page of more than 60,000 tags is read up to that tag on a Worker, where it could use up the memory", () => {
  const whole = "<br>a".repeat(TAGS_READ);

  assert.equal(workerPageReader.readablePart(whole), whole);
  assert.equal(workerPageReader.readablePart(`${whole}<title>Late</title>`), whole);
});
