import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { savedResetCode } from "../web/src/access/reset-code-memory.ts";
import { cacheChoices, readCache } from "../web/src/look/look-storage.ts";
import { whileRefusingReads } from "./browser-storage.ts";
import { withFreshStorage } from "./library-storage.ts";

describe("a browser that refuses to read its storage for a moment", () => {
  withFreshStorage();

  it("keeps the Look and the reset code that are stored", () => {
    cacheChoices({ theme: "dark" });

    const code = savedResetCode();
    const look = readCache();

    whileRefusingReads(() => {
      cacheChoices({ style: "field" });
      savedResetCode();
    });

    assert.equal(readCache(), look);
    assert.equal(savedResetCode(), code);
  });
});
