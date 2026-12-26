import assert from "node:assert/strict";

import { afterEach, describe, it } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { keepDraft, recoverDraft } from "../web/src/reader/note-draft.ts";
import { atClock } from "./clock-fixtures.ts";
import { deletingPage } from "./deleting-page.ts";
import type { Way } from "./deleting-page.ts";
import { isStored } from "./guarded-delete-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { enter, withFreshStorage } from "./note-storage.ts";
import { storedItem } from "./reading-fixtures.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";

type Page = Awaited<ReturnType<typeof deletingPage>>;

const DRAFT = { body: "A text the owner typed.", revision: 0 };

const TIME_TO_PRESS_MS = 5000;

const FAILED = "Couldn’t delete “Private title”.";

async function answered(page: Page): Promise<void> {
  const { press, deletions, id } = page;

  await enter(page.library);
  keepDraft(page.library, id, DRAFT, null);
  press();
  assert.equal(deletions.hidden().get(id), "sending");
  await until(
    "the answer of the delete",
    () => deletions.hidden().get(id),
    (hiding) => hiding !== "sending",
  );
}

const markedElsewhere = async ({ instance, id }: Page) => {
  const marked = await instance.send("PUT", `/api/items/${String(id)}/read`, {
    read: true,
    itemRevision: 0,
  });

  assert.equal(marked.status, 200);
};

describe("what the page does with the answer of the Instance to a delete", () => {
  withFreshStorage();

  afterEach(closeMessages);

  it("deletes the pressed Item and never the one the owner pressed Undo on", async (t) => {
    const { instance, id, deletions, waits, pressOnly, undoWindowEnds } = await deletingPage(t);
    const other = await storedItem(instance.core.db);

    pressOnly(id);
    assert.ok((waits[0] ?? 0) >= TIME_TO_PRESS_MS, "the owner has the time to press Undo");
    pressOnly(other);
    deletions.keep(id);
    undoWindowEnds();
    await until(
      "the answer of the delete",
      () => deletions.hidden().get(other),
      (hiding) => hiding === "gone",
    );
    assert.deepEqual(
      [await isStored(instance.core.db, id), await isStored(instance.core.db, other)],
      [true, false],
    );
  });

  it("closes the message and drops the Note draft when the Instance deletes the Item", async (t) => {
    const page = await deletingPage(t);

    await answered(page);
    assert.deepEqual(shownTexts(), []);
    assert.equal(page.deletions.hidden().get(page.id), "gone");
    assert.deepEqual(page.events, ["reads the list again"]);
    assert.equal(await isStored(page.instance.core.db, page.id), false);
    assert.equal(recoverDraft(page.library, page.id).draft, null);
  });

  it("deletes the Item also when the clock of the device is a minute behind", async (t) => {
    const behind = Date.now() - MINUTE_MS;
    const page = await atClock(
      () => behind,
      async () => {
        const opened = await deletingPage(t, { aheadMs: MINUTE_MS });

        await answered(opened);

        return opened;
      },
    );

    assert.equal(page.deletions.hidden().get(page.id), "gone");
    assert.equal(await isStored(page.instance.core.db, page.id), false);
  });

  interface Refusal {
    readonly when: string;
    readonly way?: Way;
    readonly before?: (page: Page) => Promise<void>;
    readonly says: string;
    readonly does: ReadonlyArray<string>;
  }

  const REFUSALS: ReadonlyArray<Refusal> = [
    {
      when: "the Item changed",
      before: markedElsewhere,
      says: "Couldn’t delete “Private title” because it changed.",
      does: ["takes revision 1", "reads the list again"],
    },
    {
      when: "the Instance holds another library",
      way: { library: "another" },
      says: FAILED,
      does: ["reads the list again", "reads the session again"],
    },
    {
      when: "the session ended",
      way: { cookie: "" },
      says: FAILED,
      does: ["reads the list again", "signed out"],
    },
  ];

  for (const { when, way, before, says, does } of REFUSALS) {
    it(`keeps the Item and its Note draft and says so when ${when}`, async (t) => {
      const page = await deletingPage(t, way);

      await before?.(page);
      await answered(page);
      assert.deepEqual(shownTexts(), [says]);
      assert.equal(page.deletions.hidden().size, 0);
      assert.deepEqual(page.events, does);
      assert.equal(await isStored(page.instance.core.db, page.id), true);
      assert.deepEqual(recoverDraft(page.library, page.id).draft, DRAFT);
    });
  }
});
