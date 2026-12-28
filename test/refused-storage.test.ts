import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { savedResetCode } from "../web/src/access/reset-code-memory.ts";
import { countUnsavedNotes } from "../web/src/data/unsaved-notes.ts";
import { cacheChoices, readCache } from "../web/src/look/look-storage.ts";
import { keepPlace, placeOf } from "../web/src/reader/reading-place.ts";
import type { Anchor } from "../web/src/reader/reading-place.ts";
import { refused } from "./browser-storage.ts";
import { ITEM, LIBRARY, withFreshStorage } from "./note-storage.ts";

const PLACE: Anchor = { index: 2, text: "A paragraph.", fraction: 0, offset: 12 };

const FIRST = { database: LIBRARY, itemId: ITEM };

const SECOND = { database: LIBRARY, itemId: ITEM + 1 };

function whileRefusingReads(run: () => void): void {
  refused.add("getItem");
  run();
  refused.delete("getItem");
}

describe("a browser that refuses to read its storage for a moment", () => {
  withFreshStorage();

  it("keeps the reading places, the Look and the reset code that are stored", () => {
    keepPlace(FIRST, PLACE);
    cacheChoices({ theme: "dark" });

    const code = savedResetCode();
    const look = readCache();

    whileRefusingReads(() => {
      keepPlace(SECOND, PLACE);
      cacheChoices({ style: "field" });
      savedResetCode();
    });

    assert.deepEqual(placeOf(FIRST), PLACE);
    assert.equal(readCache(), look);
    assert.equal(savedResetCode(), code);
  });

  it("does not say that no Note is unsaved", async () => {
    refused.add("ownKeys");
    assert.equal(await countUnsavedNotes(), "unknown");
  });
});
