import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";

import { fetchStandIn } from "./fetch-stand-in.ts";
import { LIBRARY } from "./library-storage.ts";
import { openNote } from "./note-page.ts";
import { drawn, reactPage } from "./react-page.ts";

const SAVED = { body: "stored", revision: 1 } as const;

function asksBeforeLeaving(): boolean {
  const event = new window.Event("beforeunload", { cancelable: true });

  window.dispatchEvent(event);

  return event.defaultPrevented;
}

describe("a reload or a closed tab", () => {
  const page = reactPage();

  it("is asked about while a Note holds words that are not saved", async () => {
    const answer = Promise.withResolvers<Response>();

    fetchStandIn(() => answer.promise);

    const { note, close } = await openNote(page, { library: LIBRARY, item: 1, read: SAVED });

    onTestFinished(close);
    assert.equal(asksBeforeLeaving(), false);
    note().edit("stored and more");
    await drawn();
    assert.equal(asksBeforeLeaving(), true);
    note().save();
    await drawn();
    assert.equal(asksBeforeLeaving(), true);
    answer.resolve(
      Response.json({ itemRevision: 2, note: { body: "stored and more", revision: 2 } }),
    );
    await vi.waitFor(() => {
      assert.equal(note().pending, false);
    });
    assert.equal(note().dirty, false);
    assert.equal(asksBeforeLeaving(), false);
  });

  it("is not asked about after the words were typed back or the Item was closed", async () => {
    const { note, close } = await openNote(page, { library: LIBRARY, item: 1, read: SAVED });

    note().edit("other");
    await drawn();
    note().edit("stored");
    await drawn();
    assert.equal(asksBeforeLeaving(), false);
    note().edit("other");
    await drawn();
    assert.equal(asksBeforeLeaving(), true);
    await close();
    assert.equal(asksBeforeLeaving(), false);
  });
});
