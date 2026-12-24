import assert from "node:assert/strict";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { pageOf } from "./highlights-page-fixtures.ts";
import type { Instance } from "./instance.ts";
import { shelf } from "./shelf-fixtures.ts";

type Counted = ReadonlyArray<{ readonly key: string; readonly color: number }>;

const byKey = (counted: Counted) =>
  Object.fromEntries(counted.map(({ key, color }) => [key, color]));

export async function topicColors(instance: Instance) {
  const list = await instance.read("GET", "/api/items?view=all", ItemListResponseSchema);
  const index = await instance.read("GET", "/api/topics", TopicIndexSchema);
  const kept = await pageOf(instance);

  return [list.counts.topics, index.topics, kept.counts.topics].map((counted) => byKey(counted));
}

export async function itemColors(instance: Instance, id: number, key: string) {
  const list = await instance.read("GET", "/api/items?view=all", ItemListResponseSchema);
  const page = await instance.read("GET", topicApiPath(key), TopicPageSchema);
  const kept = await pageOf(instance);
  const { newToday } = await shelf(instance);
  const listed = list.items.find((item) => item.id === id);
  const noted = kept.entries.find(({ item }) => item.id === id);
  const shelved = newToday.find((item) => item.id === id);

  assert.ok(listed && noted && shelved);

  return [
    listed.digestTopicColor,
    (await instance.detail(id)).digestTopicColor,
    shelved.digestTopicColor,
    noted.item.topicColor,
    page.topic.color,
  ];
}
