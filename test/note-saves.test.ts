import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { forgetSaves, openSave, runningSave, sendNote } from "../web/src/note-saves.ts";

const LIBRARY = "library-a";

const ITEM = 7;

const SENT = { body: "A text the owner typed.", revision: 3 };

function holdRequests(): (failure: Error) => void {
  const { promise, reject } = Promise.withResolvers<Response>();

  mock.method(globalThis, "fetch", () => promise);

  return reject;
}

async function lost(lose: (failure: Error) => void): Promise<void> {
  const answer = runningSave(LIBRARY, ITEM);

  lose(new TypeError("no connection"));
  assert.equal(await answer, null);
}

describe("the Note saves of a tab", () => {
  beforeEach(() => {
    mock.restoreAll();
    forgetSaves();
  });

  it("keeps the text of a save whose answer was lost", async () => {
    const lose = holdRequests();

    sendNote(LIBRARY, ITEM, SENT);
    assert.deepEqual(openSave(LIBRARY, ITEM), { ...SENT, running: true });
    await lost(lose);
    assert.deepEqual(openSave(LIBRARY, ITEM), { ...SENT, running: false });
  });

  it("holds no text after a sign-out, also of a save that loses its answer later", async () => {
    const lose = holdRequests();

    sendNote(LIBRARY, ITEM, SENT);

    const answer = runningSave(LIBRARY, ITEM);

    forgetSaves();
    lose(new TypeError("no connection"));
    assert.equal(await answer, null);
    assert.equal(openSave(LIBRARY, ITEM), null);
  });
});
