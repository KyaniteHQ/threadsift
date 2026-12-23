import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { enterDatabase, forgetDrafts, forgetLibraryEntries } from "../web/src/database-storage.ts";
import { keepDraft, recoverDraft } from "../web/src/note-draft.ts";
import { freshStorage, refused } from "./browser-storage.ts";

const ITEM = 7;

const OLD_KEY = `threadsift.note-draft.one.${String(ITEM)}`;

const draft = (body: string) => ({ body, revision: 1 });

const enter = (database: string) =>
  enterDatabase({ database, startedAt: Date.now() + 1, arrivedAt: Date.now() }, () => true);

const bodyOf = (database = "one") => recoverDraft(database, ITEM).draft?.body ?? null;

const keep = (body: string | null, old = recoverDraft("one", ITEM).old) =>
  keepDraft("one", ITEM, body === null ? null : draft(body), old);

let tab: Storage;
let local: Storage;

function withFreshStorage(): void {
  beforeEach(async () => {
    ({ tab, local } = freshStorage());
    await enter("other");
    await enter("one");
    forgetDrafts("one", ITEM);
  });
}

describe("a Note draft that the browser refuses to store", () => {
  withFreshStorage();

  it("is what the next editor opens with, and says that only this page holds it", () => {
    assert.equal(keep("first"), "stored");
    refused.add("setItem");
    assert.equal(keep("second"), "held");
    assert.equal(bodyOf(), "second");
    assert.equal(recoverDraft("one", ITEM).held, true);
  });

  it("leaves memory once a later write is stored", () => {
    refused.add("setItem");
    keep("second");
    refused.clear();
    assert.equal(keep("third"), "stored");
    tab.clear();
    assert.equal(bodyOf(), null);
  });

  it("never brings an older text back after the save or a Delete, also when the removal is refused", () => {
    keep("first");
    refused.add("removeItem");
    keep(null);
    assert.equal(bodyOf(), null);
    refused.clear();
    assert.equal(tab.length, 1);
    keep(null);
    assert.equal(tab.length, 0);

    keep("first");
    refused.add("removeItem");
    forgetDrafts("one", ITEM);
    assert.equal(bodyOf(), null);
  });

  it("keeps a draft of an earlier release until the text that replaced it is stored", () => {
    local.setItem(OLD_KEY, JSON.stringify(draft("old")));
    assert.equal(bodyOf(), "old");

    const { old } = recoverDraft("one", ITEM);

    refused.add("setItem");
    assert.equal(keep("second", old), "held");
    assert.equal(bodyOf(), "second");
    assert.notEqual(local.getItem(OLD_KEY), null);
    refused.clear();
    keep("third");
    assert.equal(local.getItem(OLD_KEY), null);
    assert.equal(bodyOf(), "third");
  });

  it("removes a draft of an earlier release that a save made old, once storage allows it", () => {
    local.setItem(OLD_KEY, JSON.stringify(draft("old")));

    const { old } = recoverDraft("one", ITEM);

    refused.add("removeItem");
    keep(null, old);
    assert.equal(bodyOf(), null);
    refused.clear();
    keep(null);
    assert.equal(local.getItem(OLD_KEY), null);
  });
});

describe("a refused Note draft follows its library", () => {
  withFreshStorage();

  it("goes when another library is entered, which stores nothing for it", async () => {
    refused.add("setItem");
    keep("second");
    refused.clear();
    await enter("two");
    assert.equal(keep("third"), "dropped");
    await enter("one");
    assert.equal(bodyOf(), null);
  });

  it("goes at sign-out, and a stored text that could not be removed does not return", async () => {
    keep("first");
    refused.add("setItem");
    keep("second");
    refused.add("removeItem");
    await forgetLibraryEntries(() => true);
    refused.clear();
    await enter("one");
    assert.equal(tab.length, 1);
    assert.equal(bodyOf(), null);
  });
});
