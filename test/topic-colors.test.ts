import assert from "node:assert/strict";
import { it } from "node:test";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { OlderSwapResponseSchema } from "../src/core/contract/shelf-contract.ts";
import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { notes, topics } from "../src/core/kernel/schema.ts";
import { pageOf } from "./highlights-page-fixtures.ts";
import type { Instance } from "./instance.ts";
import { TARGETS } from "./reading-fixtures.ts";
import { TODAY, filled, shelf } from "./shelf-fixtures.ts";

type Database = Instance["core"]["db"];

const NAMES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

async function library(db: Database) {
  const stored = await db
    .insert(topics)
    .values(NAMES.map((name) => ({ key: name, name })))
    .returning({ id: topics.id });

  const itemIds = await filled(db, TODAY, [
    ...stored.map(({ id: topicId }, at) =>
      at < 3 ? { topicId, savedAt: TODAY + at } : { topicId },
    ),
    { postText: "No Topic." },
  ]);

  await db
    .insert(notes)
    .values(
      itemIds.map((itemId) => ({ itemId, body: "Mine", revision: 1, createdAt: 1, updatedAt: 1 })),
    );

  return itemIds;
}

const byKey = (counted: ReadonlyArray<{ readonly key: string; readonly color: number }>) =>
  Object.fromEntries(counted.map(({ key, color }) => [key, color]));

const shown = (
  items: ReadonlyArray<{ readonly id: number; readonly digestTopicColor: number | null }>,
) => items.map(({ id, digestTopicColor: color }) => ({ id, color }));

for (const target of TARGETS) {
  it(`${target.name} gives the first eight Topics eight colours, the ninth the one of the first, and each Topic the same one in every answer`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const itemIds = await library(db);
    const list = await instance.read("GET", "/api/items?view=all", ItemListResponseSchema);
    const colors = byKey(list.counts.topics);

    assert.deepEqual(
      new Set(NAMES.slice(0, 8).map((name) => colors[name])),
      new Set([0, 1, 2, 3, 4, 5, 6, 7]),
    );
    assert.equal(colors["nine"], colors["one"]);

    const expected = [...NAMES.map((name) => colors[name]), null];
    const colorOfItem = new Map(itemIds.map((id, at) => [id, expected[at]]));
    const agrees = (
      items: ReadonlyArray<{ readonly id: number; readonly color: number | null }>,
      count: number,
    ) => {
      assert.equal(items.length, count);
      assert.deepEqual(
        items.map(({ color }) => color),
        items.map(({ id }) => colorOfItem.get(id)),
      );
    };

    agrees(shown(list.items), 10);
    agrees(shown(await Promise.all(itemIds.map((id) => instance.detail(id)))), 10);

    const { newToday, older } = await shelf(instance);

    assert.ok(older);
    agrees(shown([...newToday, older]), 4);

    const swapped = await instance.read("POST", "/api/shelf/older", OlderSwapResponseSchema, {
      replaces: older.id,
      day: TODAY,
    });

    agrees(shown([swapped.older]), 1);

    const kept = await pageOf(instance);

    agrees(
      kept.entries.map(({ item: { id, topicColor: color } }) => ({ id, color })),
      10,
    );
    assert.deepEqual(byKey(kept.counts.topics), colors);

    const index = await instance.read("GET", "/api/topics", TopicIndexSchema);

    assert.deepEqual(byKey(index.topics), colors);

    const page = await instance.read("GET", "/api/topics/nine", TopicPageSchema);

    assert.equal(page.topic.color, colors["nine"]);
  });
}
