import assert from "node:assert/strict";

import { it } from "vitest";

import { digests, topics } from "../src/core/schema/schema.ts";
import { readOverview } from "../src/features/wiki/core/topic-overview-input.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

it("a Topic overview is written from the first 3 key points of each Digest, newest Digest first", async () => {
  using stored = instanceDatabase();
  const { db } = stored;

  await db.insert(topics).values({ id: 1, key: "stars", name: "Stars" });

  const digested = async (title: string, createdAt: number) => {
    const itemId = await storedItem(db, { topicId: 1 });
    const keyPoints = ["one", "two", "three", "four"];

    await db
      .insert(digests)
      .values({ itemId, title, summary: "Short.", keyPoints, generation: 0, createdAt });
  };

  await digested("Newer", 2);
  await digested("Older", 1);

  const read = await readOverview(db, 1);

  assert.deepEqual(
    read?.added.map(({ title, keyPoints }) => [title, keyPoints]),
    [
      ["Newer", ["one", "two", "three"]],
      ["Older", ["one", "two", "three"]],
    ],
  );
});
