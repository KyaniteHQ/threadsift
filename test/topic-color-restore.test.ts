import assert from "node:assert/strict";
import { it } from "node:test";

import { notes, topics } from "../src/core/kernel/schema.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { TARGETS } from "./reading-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { TODAY, filled } from "./shelf-fixtures.ts";
import { itemColors, topicColors } from "./topic-color-answers.ts";

const TOPICS = [
  { id: -1, key: "minus one", name: "Minus one" },
  { id: -8, key: "minus eight", name: "Minus eight" },
  { id: -9, key: "minus nine", name: "Minus nine" },
  { id: -2, key: "empty", name: "Empty" },
] as const;

const COLORS = { "minus one": 7, "minus eight": 0, "minus nine": 7, empty: 6 } as const;

for (const target of TARGETS) {
  it(`${target.name} gives a Topic whose number is negative in a Restore one of the eight colours in every answer`, async (t) => {
    const source = await Instance.start();

    t.after(() => source.close());
    await source.setUp();

    const { db } = source.core;

    await db.insert(topics).values([...TOPICS]);

    const [itemId = 0] = await filled(db, TODAY, [
      { topicId: -1, savedAt: TODAY },
      { topicId: -8 },
      { topicId: -9 },
    ]);

    await db
      .insert(notes)
      .values({ itemId, body: "Mine", revision: 1, createdAt: 1, updatedAt: 1 });

    const zip = await exportedZip(source);
    const { instance, refresh } = await target(t);

    await startedRestore(instance, zip);
    await restoredDone(instance);
    await refresh();

    assert.deepEqual(await topicColors(instance), [COLORS, COLORS, COLORS]);
    assert.deepEqual(await itemColors(instance, itemId, "minus one"), [7, 7, 7, 7, 7]);
  });
}
