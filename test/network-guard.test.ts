import assert from "node:assert/strict";

import { describe, it } from "vitest";

describe("a test that asks a host outside this machine", () => {
  it.fails("fails, although the code under test handles the refusal", async () => {
    await assert.rejects(fetch("http://example.com/"), /fetch failed/u);
  });

  it.fails("fails for an address as well as for a name", async () => {
    await assert.rejects(fetch("https://93.184.215.14/"), /fetch failed/u);
  });
});
