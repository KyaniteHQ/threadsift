import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { enterDatabase, forgetDrafts, forgetLibraryEntries } from "../web/src/database-storage.ts";
import { keepDraft, recoverDraft } from "../web/src/note-draft.ts";

type Refusal = "setItem" | "removeItem";
const refused = new Set<Refusal>();

function answer(call: Refusal, change: () => void): void {
  if (refused.has(call)) throw new Error("storage refuses");

  change();
}

function browserStorage(): Storage {
  const values = new Map<string, string>();

  return new Proxy<Storage>(
    {
      get length() {
        return values.size;
      },
      clear: () => {
        values.clear();
      },
      key: (at) => [...values.keys()][at] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        answer("setItem", () => {
          values.set(key, value);
        });
      },
      removeItem: (key) => {
        answer("removeItem", () => {
          values.delete(key);
        });
      },
    },
    {
      ownKeys: () => [...values.keys()],
      getOwnPropertyDescriptor: (_, key) => ({
        configurable: true,
        enumerable: true,
        value: values.get(String(key)),
      }),
    },
  );
}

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

const STORES = ["sessionStorage", "localStorage"] as const;

function withFreshStorage(): void {
  const before = STORES.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );

  beforeEach(async () => {
    refused.clear();
    tab = browserStorage();
    local = browserStorage();
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: tab });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });
    await enter("other");
    await enter("one");
    forgetDrafts("one", ITEM);
  });

  afterEach(() => {
    for (const [name, descriptor] of before) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  });
}

function refuseLocal(): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get: () => {
      throw new Error("storage refuses");
    },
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

describe("a stored Note draft when the browser refuses only the other storage", () => {
  withFreshStorage();

  it("is offered, and stays stored until the owner saves or clears it", () => {
    keep("typed before");
    refuseLocal();
    assert.equal(bodyOf(), "typed before");
    keep("typed before");
    assert.equal(tab.length, 1);
    keep(null);
    assert.equal(tab.length, 0);
    assert.equal(bodyOf(), null);
  });

  it("is offered when the library could not be noted in a full storage", () => {
    keep("typed before");
    local.clear();
    assert.equal(bodyOf(), "typed before");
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
