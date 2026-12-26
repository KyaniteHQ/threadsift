import assert from "node:assert/strict";

import { it } from "vitest";

import { createItemWrites } from "../web/src/store/item-writes.ts";
import { libraryMarks } from "../web/src/store/library-marks.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { storedItem, storedReading } from "./reading-fixtures.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";
import { until } from "./until.ts";

it("stores the last of three quick presses on the read mark of an Item, and says nothing", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  t.onTestFinished(closeMessages);
  await instance.setUp();
  fetchStandIn((path, init) => instance.request(path, init));

  const { db } = instance.core;
  const id = await storedItem(db);
  const marks = libraryMarks(
    { name: instance.database.libraryName(), recheck: () => {} },
    createItemWrites(),
    () => null,
  );
  const item = { id, revision: 0, title: "Pressed" };

  for (const read of [true, false, true]) marks.press(item, read);
  await until(() => marks.wishes().size === 0);
  assert.deepEqual(shownTexts(), []);

  const { read, revision } = await storedReading(db, id);

  assert.deepEqual([read, revision], [true, 2]);
});
