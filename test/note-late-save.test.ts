import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { refused } from "./browser-storage.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { openNote } from "./note-page.ts";
import { enter } from "./note-storage.ts";
import { drawn, reactPage } from "./react-page.ts";
import { storedItem } from "./reading-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";

const STORED = "stored before";

const DRAFTS = "threadsift.note-draft.";

const storedDrafts = () =>
  [sessionStorage, localStorage].flatMap((storage) =>
    Object.keys(storage).filter((key) => key.startsWith(DRAFTS)),
  );

async function library(t: TestContext) {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const item = await storedItem(instance.core.db);
  const name = instance.database.libraryName();
  const path = `/api/items/${String(item)}/note`;
  const answers = new Set<Promise<Response>>();
  let late: RequestInit | null = null;
  let loses = false;

  await enter(name);
  fetchStandIn((_, init) => {
    if (loses) {
      loses = false;
      late = init;

      return Promise.reject(new TypeError("no connection"));
    }

    const answer = instance.request(path, init);

    answers.add(answer);

    return answer;
  });

  const noteNow = async () => (await instance.detail(item)).note;

  return {
    noteNow,
    keptElsewhere: async (body: string) => {
      const { revision } = await noteNow();

      assert.equal((await instance.send("PUT", path, { body, revision })).status, 200);
    },
    open: async (page: Readonly<Element>) =>
      openNote(page, { library: name, item, read: await noteNow() }),
    restores: () => {
      holdLibrary(instance, "running", null);
    },
    losesNext: () => {
      loses = true;
    },
    storesLate: async () => {
      assert.ok(late);
      assert.equal((await instance.request(path, late)).status, 200);
    },
    answered: async () => {
      await Promise.all(answers);
      await drawn();
      await drawn();
    },
  };
}

type Library = Awaited<ReturnType<typeof library>>;

type Opened = Awaited<ReturnType<typeof openNote>>;

async function asksAfterTheLateSave(page: Readonly<Element>, world: Library, first: Opened) {
  assert.equal(first.note().failed, true);
  assert.equal(first.note().newer, null);
  first.note().edit(STORED);
  await drawn();
  await first.close();

  const again = await world.open(page);
  onTestFinished(() => again.close());

  assert.equal(again.note().draft, STORED);
  await world.storesLate();
  await again.reads(await world.noteNow());
  assert.equal(again.note().draft, STORED);
  assert.equal(again.note().newer?.body, "sent");
  again.note().keepMine();
  await world.answered();
  assert.equal((await world.noteNow()).body, STORED);
  assert.equal(again.note().dirty, false);
}

describe("a Note save whose answer was lost and that the Instance stores after the Reader opened again", () => {
  const page = reactPage();

  it("asks in the same way after Keep mine, which withdraws the version it was to replace", async (t) => {
    const world = await library(t);

    await world.keptElsewhere(STORED);

    const first = await world.open(page);

    await world.keptElsewhere("of another device");
    first.note().edit("sent");
    await drawn();
    first.note().save();
    await world.answered();
    assert.equal(first.note().newer?.body, "of another device");
    world.losesNext();
    first.note().keepMine();
    await drawn();
    await asksAfterTheLateSave(page, world, first);
  });
});

describe("a Note save that the Instance refused because it is restoring", () => {
  const page = reactPage();

  it("is a draft in the next editor, not a save without an answer", async (t) => {
    const world = await library(t);
    const first = await world.open(page);

    world.restores();
    first.note().edit("typed");
    await drawn();
    first.note().save();
    await world.answered();
    await first.close();

    const again = await world.open(page);
    onTestFinished(() => again.close());

    assert.deepEqual([again.note().draft, again.note().failed], ["typed", false]);
  });
});

describe("Note text the owner typed and did not save", () => {
  const page = reactPage();

  it("stays when a read brings a Note that another device saved", async (t) => {
    const world = await library(t);
    const editor = await world.open(page);
    onTestFinished(() => editor.close());

    editor.note().edit("typed");
    await drawn();
    await world.keptElsewhere("of another device");
    await editor.reads(await world.noteNow());
    assert.equal(editor.note().draft, "typed");
  });

  it("comes back in the next editor after its save was refused", async (t) => {
    const world = await library(t);
    const first = await world.open(page);

    first.note().edit("typed");
    await drawn();
    await world.keptElsewhere("of another device");
    first.note().save();
    await world.answered();
    await first.close();

    const again = await world.open(page);
    onTestFinished(() => again.close());

    assert.equal(again.note().draft, "typed");
  });

  it("is saved against the revision it was typed on, so a Note of another device is not overwritten", async (t) => {
    const world = await library(t);
    const first = await world.open(page);

    first.note().edit("typed");
    await drawn();
    await first.close();
    await world.keptElsewhere("of another device");

    const again = await world.open(page);
    onTestFinished(() => again.close());

    again.note().save();
    await world.answered();
    assert.deepEqual(
      [(await world.noteNow()).body, again.note().newer?.body],
      ["of another device", "of another device"],
    );
  });
});

describe("a Note draft that the browser refuses to store", () => {
  const page = reactPage();

  it("says so, comes back in the next editor, and is gone with the stored one once it is saved", async (t) => {
    const world = await library(t);
    const first = await world.open(page);

    first.note().edit("stored");
    await drawn();
    assert.equal(storedDrafts().length, 1);
    refused.add("setItem");
    first.note().edit("refused");
    await drawn();
    assert.equal(first.note().onlyHere, true);
    await first.close();

    const again = await world.open(page);

    assert.equal(again.note().draft, "refused");
    assert.equal(again.note().onlyHere, true);
    refused.clear();
    again.note().save();
    await world.answered();
    assert.equal((await world.noteNow()).body, "refused");
    assert.equal(again.note().onlyHere, false);
    assert.deepEqual(storedDrafts(), []);
    await again.close();
    await world.keptElsewhere("newer");

    const last = await world.open(page);
    onTestFinished(() => last.close());

    assert.equal(last.note().draft, "newer");
    assert.equal(last.note().dirty, false);
  });
});
