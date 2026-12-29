import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { readLog } from "../src/core/log/log-read.ts";
import {
  itemLogDropped,
  loggedDigest,
  loggedRelated,
  loggedTopic,
} from "../src/core/log/log-writes.ts";
import { digests, logEntries, topics } from "../src/core/schema/schema.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const TOPIC = { id: 7, key: "stars", name: "Stars" };

describe("the Log", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const shown = async () =>
    (await readLog(stored.db, null)).entries.map(({ id: _id, at: _at, ...entry }) => entry);

  const topicAdded = () =>
    stored.db.insert(topics).values(TOPIC).onConflictDoNothing({ target: topics.key });

  const digested = async (title: string) => {
    const id = await storedItem(stored.db, { topicId: TOPIC.id });

    await loggedDigest(stored.db, { itemId: id, title, topicKey: TOPIC.key, tagKeys: "[]" });
    await stored.db
      .insert(digests)
      .values({ itemId: id, title, summary: "Short.", keyPoints: [], generation: 0, createdAt: 1 });

    return id;
  };

  it("names a Topic when the same batch adds it, and not when it was there", async () => {
    const once = [{ action: "topic", topic: { key: TOPIC.key, name: TOPIC.name } }];

    await stored.db.batch(loggedTopic(stored.db, TOPIC.key, topicAdded()));
    assert.deepEqual(await shown(), once);

    await stored.db.batch(loggedTopic(stored.db, TOPIC.key, topicAdded()));
    assert.deepEqual(await shown(), once);
  });

  it("still shows a stored entry about a Topic overview", async () => {
    await topicAdded();
    await stored.db.insert(logEntries).values({
      at: 1,
      action: "overview",
      topic: TOPIC.name,
      topicId: TOPIC.id,
      added: 3,
      removed: 1,
    });

    assert.deepEqual(await shown(), [
      {
        action: "overview",
        topic: { key: TOPIC.key, name: TOPIC.name },
        added: 3,
        removed: 1,
      },
    ]);
  });

  it("holds the number of Related Items, and nothing for none", async () => {
    await topicAdded();

    const id = await digested("Quasar");

    assert.deepEqual(loggedRelated(stored.db, id, 0), []);

    for (const picks of [1, 4]) {
      for (const write of loggedRelated(stored.db, id, picks)) await write;

      const [entry] = await shown();

      assert.deepEqual(entry, { action: "related", item: { id, title: "Quasar" }, picks });
    }
  });

  it("loses every entry of a withdrawn Item and keeps those of the others", async () => {
    await topicAdded();

    await storedItem(stored.db);

    const kept = await digested("Kept");
    const gone = await digested("Gone");
    const later = await digested("Later");

    await itemLogDropped(stored.db, gone);

    assert.deepEqual(
      (await shown()).map((entry) => ("item" in entry ? entry.item.id : null)),
      [later, kept],
    );
  });
});
