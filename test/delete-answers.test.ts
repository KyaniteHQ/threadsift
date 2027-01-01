import assert from "node:assert/strict";

import { afterEach, describe, it, vi } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { digests } from "../src/core/schema/schema.ts";
import { atClock } from "./clock-fixtures.ts";
import { deletingPage } from "./deleting-page.ts";
import type { Way } from "./deleting-page.ts";
import { savedNote } from "./export-restore-fixtures.ts";
import { isStored } from "./guarded-delete-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { storedItem, storedVersions } from "./reading-fixtures.ts";
import { seedPair } from "./related-fixtures.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";

type Page = Awaited<ReturnType<typeof deletingPage>>;

const TIME_TO_PRESS_MS = 5000;

const FAILED = "Couldn’t delete “Private title”.";

async function answered(page: Page): Promise<void> {
  const { press, deletions, id } = page;

  press();
  assert.equal(deletions.hidden().get(id), "sending");
  await until(
    "the answer of the delete",
    () => deletions.hidden().get(id),
    (hiding) => hiding !== "sending",
  );
}

const notedElsewhere = ({ instance, id }: Page) => savedNote(instance, id, "A note.");

describe("what the page does with the answer of the Instance to a delete", () => {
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

  it("deletes the Item when the page closes while Undo is offered, but never the one Undo kept", async (t) => {
    const { instance, id, deletions, pressOnly } = await deletingPage(t);
    const kept = await storedItem(instance.core.db);
    const send = vi.spyOn(globalThis, "fetch");

    pressOnly(kept);
    deletions.keep(kept);
    pressOnly(id);
    deletions.pageHides();
    await until(
      "the answer of the delete",
      () => deletions.hidden().get(id),
      (hiding) => hiding === "gone",
    );
    assert.deepEqual(
      [await isStored(instance.core.db, id), await isStored(instance.core.db, kept)],
      [false, true],
    );
    assert.deepEqual(
      send.mock.calls.map(([, init]) => init?.keepalive),
      [true],
    );
  });

  interface Pair {
    readonly when: string;
    readonly noted: "never" | "before" | "after";
    readonly gone: boolean;
  }

  const PAIRS: ReadonlyArray<Pair> = [
    { when: "nothing else changed", noted: "never", gone: true },
    { when: "its Note changed before the first delete", noted: "before", gone: false },
    { when: "its Note changed after the first delete", noted: "after", gone: false },
  ];

  for (const { when, noted, gone } of PAIRS) {
    it(`${gone ? "deletes" : "keeps"} an Item that listed the Item deleted just before it when ${when}`, async (t) => {
      const { instance, id: first, deletions, undoWindowEnds } = await deletingPage(t);
      const { db } = instance.core;
      const second = await storedItem(db, { title: "Second" });

      await db.insert(digests).values(
        [first, second].map((itemId) => ({
          itemId,
          title: "A title",
          keyPoints: [],
          generation: 0,
          createdAt: 1,
        })),
      );
      seedPair(instance, second, first, 0, "Both are about stars.");
      seedPair(instance, first, second, 0, "Both are about stars.");

      const settled = (id: number) =>
        until(
          "the answer of the delete",
          () => deletions.hidden().get(id),
          (hiding) => hiding !== "sending" && hiding !== "waiting",
        );
      const seen = await Promise.all(
        [first, second].map(async (id) => ({
          id,
          revision: (await storedVersions(db, id)).revision,
          title: "Private title",
          processing: false,
        })),
      );

      if (noted === "before") await savedNote(instance, second, "A note.");

      const [firstPress, secondPress] = seen;

      assert.ok(firstPress !== undefined && secondPress !== undefined);
      deletions.press(firstPress);

      if (noted === "after") {
        undoWindowEnds();
        await settled(first);
        await savedNote(instance, second, "A note.");
      }

      deletions.press(secondPress);
      undoWindowEnds();
      await settled(first);
      await settled(second);

      assert.deepEqual([await isStored(db, first), await isStored(db, second)], [false, !gone]);
      assert.deepEqual(shownTexts(), gone ? [] : ["Couldn’t delete “A title” because it changed."]);
    });
  }

  it("closes the message when the Instance deletes the Item", async (t) => {
    const page = await deletingPage(t);

    await answered(page);
    assert.deepEqual(shownTexts(), []);
    assert.equal(page.deletions.hidden().get(page.id), "gone");
    assert.deepEqual(page.events, ["reads the list again"]);
    assert.equal(await isStored(page.instance.core.db, page.id), false);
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
      before: notedElsewhere,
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
    it(`keeps the Item and says so when ${when}`, async (t) => {
      const page = await deletingPage(t, way);

      await before?.(page);
      await answered(page);
      assert.deepEqual(shownTexts(), [says]);
      assert.equal(page.deletions.hidden().size, 0);
      assert.deepEqual(page.events, does);
      assert.equal(await isStored(page.instance.core.db, page.id), true);
    });
  }
});
