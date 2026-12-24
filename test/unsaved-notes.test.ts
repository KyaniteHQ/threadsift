import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { SIGN_OUT_LOSS } from "../web/src/access-text.ts";
import { forgetLibraryEntries } from "../web/src/database-storage.ts";
import { keepDraft } from "../web/src/note-draft.ts";
import { lossText, shouldAsk } from "../web/src/sign-out-ask.ts";
import { NOTE_DRAFTS, countUnsavedNotes } from "../web/src/unsaved-notes.ts";
import { ITEM, LIBRARY, enter, withFreshStorage } from "./note-storage.ts";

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

  it("counts none when no draft exists", async () => {
    assert.equal(await countUnsavedNotes(), 0);
  });

  it("counts a draft typed in this tab", async () => {
    typed(ITEM);
    assert.equal(await countUnsavedNotes(), 1);
    typed(ITEM + 1);
    assert.equal(await countUnsavedNotes(), 2);
  });

  it("counts the draft of another tab by the lock that tab holds", async () => {
    typed(ITEM);

    const release = holdLockOf(`${NOTE_DRAFTS}${LIBRARY}.99`);

    assert.equal(await countUnsavedNotes(), 2);
    release();
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 1);
  });

  it("counts the draft that an older build left in localStorage", async () => {
    localStorage.setItem(
      `${NOTE_DRAFTS}${LIBRARY}.55`,
      JSON.stringify({ body: "old", revision: 1 }),
    );
    assert.equal(await countUnsavedNotes(), 1);
  });

  it("counts a draft once when this tab and an older build hold it", async () => {
    typed(ITEM);
    localStorage.setItem(`${NOTE_DRAFTS}${LIBRARY}.${String(ITEM)}`, "{}");
    assert.equal(await countUnsavedNotes(), 1);
  });

  it("stops counting a draft once it is removed", async () => {
    typed(ITEM);
    keepDraft(LIBRARY, ITEM, null, null);
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 0);
  });

  it("stops counting the drafts of a library that this tab left", async () => {
    typed(ITEM);
    await enter("other");
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 0);
  });

  it("stops counting the drafts that a sign-out removed", async () => {
    typed(ITEM);
    await forgetLibraryEntries(() => true);
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 0);
  });

  it("is unknown when the lock of this tab's own draft could not be requested", async (t) => {
    t.mock.method(navigator.locks, "request", () => Promise.reject(new Error("no lock")));
    typed(ITEM);
    await nextTurn();
    assert.equal(await countUnsavedNotes(), "unknown");
  });

  it("counts this tab's own draft before its lock is granted", async (t) => {
    t.mock.method(navigator.locks, "request", () => new Promise(() => {}));
    typed(ITEM);
    await nextTurn();
    assert.equal(await countUnsavedNotes(), 1);
  });

  it("is unknown when the browser cannot list its locks", async (t) => {
    t.mock.method(navigator.locks, "query", () => Promise.reject(new Error("no locks")));
    assert.equal(await countUnsavedNotes(), "unknown");
  });
});

describe("the question before a sign-out", () => {
  it("is asked again only when the number of Notes grew since it was asked", () => {
    assert.equal(shouldAsk(0, 0), false);
    assert.equal(shouldAsk(0, 1), true);
    assert.equal(shouldAsk(2, 2), false);
    assert.equal(shouldAsk(2, 1), false);
    assert.equal(shouldAsk(2, 3), true);
  });

  it("treats a count that fails as an unknown number, asked once", () => {
    assert.equal(shouldAsk(0, "unknown"), true);
    assert.equal(shouldAsk(3, "unknown"), true);
    assert.equal(shouldAsk("unknown", "unknown"), false);
    assert.equal(shouldAsk("unknown", 4), false);
  });

  it("says the number of Notes, or says Notes without a number", () => {
    assert.equal(lossText(1), SIGN_OUT_LOSS.one);
    assert.equal(lossText(3), SIGN_OUT_LOSS.many.replace("{count}", "3"));
    assert.equal(lossText("unknown"), SIGN_OUT_LOSS.unknown);
  });
});
