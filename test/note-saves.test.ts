import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import {
  forgetLibraryEntries,
  forgetTabNotesOfOtherLibraries,
} from "../web/src/database-storage.ts";
import { openSave, sendNote } from "../web/src/note-saves.ts";
import { ITEM, LIBRARY, enter, noteLibraryAsAnotherTab, withFreshStorage } from "./note-storage.ts";

const SENT = { body: "A text the owner typed.", revision: 3 };

function sendHeld() {
  const { promise, reject } = Promise.withResolvers<Response>();

  mock.method(globalThis, "fetch", () => promise);

  const answer = sendNote(LIBRARY, ITEM, SENT);

  return async (): Promise<void> => {
    reject(new TypeError("no connection"));
    assert.equal(await answer, null);
  };
}

const kept = () => {
  const save = openSave(LIBRARY, ITEM);

  return save === null ? null : { body: save.body, running: save.answer !== null };
};

describe("the Note saves of a tab", () => {
  withFreshStorage();

  afterEach(() => {
    mock.restoreAll();
  });

  it("keeps the text of a save whose answer was lost", async () => {
    const lose = sendHeld();

    assert.deepEqual(kept(), { body: SENT.body, running: true });
    await lose();
    assert.deepEqual(kept(), { body: SENT.body, running: false });
  });

  it("holds no text after a sign-out in this tab, also of a save that loses its answer later", async () => {
    const lose = sendHeld();

    await forgetLibraryEntries(() => true);
    await enter(LIBRARY);
    assert.equal(kept(), null);
    await lose();
    assert.equal(kept(), null);
  });

  it("holds no text after a sign-out in another tab, and keeps it while the library stays", async () => {
    const lose = sendHeld();

    await lose();
    forgetTabNotesOfOtherLibraries();
    assert.deepEqual(kept(), { body: SENT.body, running: false });
    noteLibraryAsAnotherTab(null);
    forgetTabNotesOfOtherLibraries();
    await enter(LIBRARY);
    assert.equal(kept(), null);
  });

  it("holds no text of a save that was sent after a sign-out in another tab", async () => {
    noteLibraryAsAnotherTab(null);
    forgetTabNotesOfOtherLibraries();
    await sendHeld()();
    await enter(LIBRARY);
    assert.equal(kept(), null);
  });

  it("holds no text of a library this tab left for another one", async () => {
    await sendHeld()();
    await enter("other");
    await enter(LIBRARY);
    assert.equal(kept(), null);
  });
});
