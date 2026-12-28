import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

import { describe, it } from "vitest";

import { NOTE_DRAFTS, countUnsavedNotes } from "../web/src/data/unsaved-notes.ts";
import { keepDraft } from "../web/src/reader/note-draft.ts";
import { refused } from "./browser-storage.ts";
import { ITEM, LIBRARY, withFreshStorage } from "./note-storage.ts";

const LOCK = "threadsift.unsaved.";

const typed = (item: number) =>
  keepDraft(LIBRARY, item, { body: "A text the owner typed.", revision: 1 }, null);

function holdLockOf(key: string): () => void {
  const { promise, resolve } = Promise.withResolvers<void>();

  void navigator.locks.request(LOCK + key, { mode: "shared" }, () => promise);

  return resolve;
}

describe("the Notes that signing out would remove", () => {
  withFreshStorage();

  it("counts the draft of another tab by the lock that tab holds", async () => {
    typed(ITEM);

    const release = holdLockOf(`${NOTE_DRAFTS}${LIBRARY}.99`);

    assert.equal(await countUnsavedNotes(), 2);
    release();
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 1);
  });

  it("tells the other tabs of a draft that only the memory of this tab holds", async () => {
    refused.add("setItem").add("ownKeys");
    typed(ITEM);
    refused.clear();

    const { held = [] } = await navigator.locks.query();

    assert.deepEqual(
      held.map(({ name = "" }) => name).filter((name) => name.startsWith(LOCK)),
      [`${LOCK}${NOTE_DRAFTS}${LIBRARY}.${String(ITEM)}`],
    );
  });
});
