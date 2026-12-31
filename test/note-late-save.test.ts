import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { openNote } from "./note-page.ts";
import { drawn, reactPage } from "./react-page.ts";
import { storedItem } from "./reading-fixtures.ts";

const STORED = "stored before";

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

describe("a Note save whose answer was lost and that the Instance stores later", () => {
  const page = reactPage();

  it("asks which text to keep, also when it was itself sent by Keep mine", async (t) => {
    const world = await library(t);

    await world.keptElsewhere(STORED);

    const editor = await world.open(page);
    onTestFinished(() => editor.close());

    await world.keptElsewhere("of another device");
    editor.note().edit("sent");
    await drawn();
    editor.note().save();
    await world.answered();
    assert.equal(editor.note().newer?.body, "of another device");
    world.losesNext();
    editor.note().keepMine();
    await drawn();
    assert.equal(editor.note().refusal, "failed");
    assert.equal(editor.note().newer, null);
    editor.note().edit(STORED);
    await drawn();
    await world.storesLate();
    await editor.reads(await world.noteNow());
    assert.equal(editor.note().draft, STORED);
    assert.equal(editor.note().newer?.body, "sent");
    editor.note().keepMine();
    await world.answered();
    assert.equal((await world.noteNow()).body, STORED);
    assert.equal(editor.note().dirty, false);
  });
});

describe("Note text the owner typed and did not save", () => {
  const page = reactPage();

  it("stays when a read brings the Note of another device, and does not write over that Note unasked", async (t) => {
    const world = await library(t);
    const editor = await world.open(page);
    onTestFinished(() => editor.close());

    editor.note().edit("typed");
    await drawn();
    await world.keptElsewhere("of another device");
    await editor.reads(await world.noteNow());
    assert.equal(editor.note().draft, "typed");
    editor.note().save();
    await world.answered();
    assert.deepEqual(
      [(await world.noteNow()).body, editor.note().draft, editor.note().newer?.body],
      ["of another device", "typed", "of another device"],
    );
  });
});
