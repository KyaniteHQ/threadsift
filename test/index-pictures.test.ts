import assert from "node:assert/strict";
import { it } from "node:test";

import { eq } from "drizzle-orm";

import { fileRouteOf } from "../src/core/contract/file-keys.ts";
import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { items, media, topics } from "../src/core/kernel/schema.ts";
import type { Instance } from "./instance.ts";
import { storedPicture } from "./picture-page.ts";
import { TARGETS, storedItem } from "./reading-fixtures.ts";

type Database = Instance["core"]["db"];

const NAMES = ["empty", "pictured", "same moment", "wordless", "worded"] as const;

async function filled(db: Database) {
  const rows = await db
    .insert(topics)
    .values(NAMES.map((key) => ({ key, name: key })))
    .returning({ id: topics.id });
  const [, pictured = 0, moment = 0, wordless = 0, worded = 0] = rows.map(({ id }) => id);

  const stored = async (topicId: number, savedAt: number, postText: string, file?: string) => {
    const itemId = await storedItem(db, { topicId, savedAt, postText });

    if (file !== undefined) {
      await storedPicture(db, itemId, file);
    }

    return itemId;
  };

  await stored(pictured, 1, "The oldest words.", "oldest.png");
  const newest = await stored(pictured, 2, "The middle words.", "newest.png");
  await stored(pictured, 3, "The newest words.");
  await stored(moment, 5, "The first of two.", "first.png");
  const second = await stored(moment, 5, "The second of two.", "second.png");
  const blank = await stored(wordless, 1, "");
  await stored(worded, 1, "Old words.");
  const words = await stored(worded, 2, "New words. More of them.");
  await stored(worded, 0, "Oldest words.");

  return { newest, second, blank, words };
}

const picture = (itemId: number, file: string) => ({
  url: fileRouteOf(`items/${String(itemId)}/${file}`),
  alt: file,
});

for (const target of TARGETS) {
  it(`${target.name} gives each Topic of the Index the picture of its newest Item that has one, else the Cover of its newest Item`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const { newest, second, blank, words } = await filled(db);

    const { topics: listed } = await instance.read("GET", "/api/topics", TopicIndexSchema);

    assert.deepEqual(
      listed.map(({ key, itemId, image, source, cover }) => [key, itemId, image, source, cover]),
      [
        ["empty", null, null, null, null],
        ["pictured", newest, picture(newest, "newest.png"), "article", "The middle words."],
        ["same moment", second, picture(second, "second.png"), "article", "The second of two."],
        ["worded", words, null, "article", "New words."],
        ["wordless", blank, null, "article", null],
      ],
    );

    await db.delete(media).where(eq(media.itemId, newest));
    await db.update(items).set({ topicId: null }).where(eq(items.id, second));

    const { topics: later } = await instance.read(
      "GET",
      "/api/topics?cursor=empty",
      TopicIndexSchema,
    );

    assert.deepEqual(
      later.map(({ image }) => image?.alt ?? null),
      ["oldest.png", "first.png", null, null],
    );
  });
}
