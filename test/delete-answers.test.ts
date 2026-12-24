import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { keepDraft, recoverDraft } from "../web/src/note-draft.ts";
import { deletingPage } from "./deleting-page.ts";
import type { Way } from "./deleting-page.ts";
import { deletePress, isStored } from "./guarded-delete-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { enter, withFreshStorage } from "./note-storage.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";

type Page = Awaited<ReturnType<typeof deletingPage>>;

const DRAFT = { body: "A text the owner typed.", revision: 0 };

const FAILED = "The deletion of “Private title” did not go through.";

const HOUR_MS = 3_600_000;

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

const deletedElsewhere = async ({ instance, id }: Page) => {
  assert.equal((await deletePress(instance, id)).status, 200);
};

describe("what the page does with the answer of the Instance to a delete", () => {
  withFreshStorage();

  afterEach(closeMessages);

  const gone = [
    ["deletes the Item", async () => {}],
    ["finds the Item gone", deletedElsewhere],
  ] as const;

  for (const [answer, before] of gone) {
    it(`closes the message and drops the Note draft when the Instance ${answer}`, async (t) => {
      const page = await deletingPage(t);

      await before(page);
      await answered(page);
      assert.deepEqual(shownTexts(), []);
      assert.equal(page.deletions.hidden().get(page.id), "gone");
      assert.deepEqual(page.events, ["reads the list again"]);
      assert.equal(await isStored(page.instance.core.db, page.id), false);
      assert.equal(recoverDraft(page.library, page.id).draft, null);
    });
  }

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
      says: "This deletion did not go through: “Private title” has changed.",
      does: ["takes revision 1", "reads the list again"],
    },
    {
      when: "the Item changed while it was processed",
      way: { processing: true },
      before: markedElsewhere,
      says: "This deletion did not go through: “Private title” was still being processed.",
      does: ["takes revision 1", "reads the list again"],
    },
    {
      when: "the request is too late",
      way: { aheadMs: -HOUR_MS },
      says: FAILED,
      does: ["takes revision 0", "reads the list again"],
    },
    {
      when: "its deadline is too far ahead",
      way: { aheadMs: HOUR_MS },
      says: FAILED,
      does: ["reads the list again"],
    },
    {
      when: "the owner signed in again",
      way: { signIn: "an earlier one" },
      says: FAILED,
      does: ["reads the list again", "reads the session again"],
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
    {
      when: "the Instance is of a release without the route",
      way: { route: "no-such-route" },
      says: "This page and Threadsift have different versions.",
      does: ["reads the list again"],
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
