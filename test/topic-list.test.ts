import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { it } from "vitest";

import { TOPIC_COLORS } from "../src/core/contract/topic-color.ts";
import { TopicListSchema } from "../src/core/contract/topic-list-contract.ts";
import { HUES } from "../web/src/reader/tag-hue.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

const TWO_PAGES = 52;

it("lists each Topic once with its Item count, İstanbul and istanbul as one, in the order of the keys", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await paste(instance, "ferries", { title: "Item ferries", topic: "İstanbul" });
  await paste(instance, "bridges", { title: "Item bridges", topic: "istanbul" });
  await paste(instance, "embeddings", { title: "Item embeddings", topic: "AI/ML" });
  await paste(instance, "plain", { title: "Item plain", topic: "Zebras" });

  assert.deepEqual(await instance.read("GET", "/api/v1/topics", TopicListSchema), {
    topics: [
      { name: "AI/ML", itemCount: 1 },
      { name: "İstanbul", itemCount: 2 },
      { name: "Zebras", itemCount: 1 },
    ],
    next: null,
  });
});

it("lists every Topic that has Items once over two pages", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  instance.database.exec(
    `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(TWO_PAGES)}) insert into topics (id, key, name) select i, printf('topic %02d', i), printf('Topic %02d', i) from n`,
  );

  instance.database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at, topic_id) select 'other', 'link', 'https://a.example/' || id, 'https://a.example/' || id, 1, id from topics",
  );
  instance.database.exec("insert into topics (key, name) values ('unused', 'Unused')");

  const first = await instance.read("GET", "/api/v1/topics", TopicListSchema);
  const second = await instance.read(
    "GET",
    `/api/v1/topics?cursor=${encodeURIComponent(first.next ?? "")}`,
    TopicListSchema,
  );

  assert.deepEqual([first.topics.length, second.topics.length], [50, TWO_PAGES - 50]);
  assert.equal(second.next, null);
  assert.deepEqual(
    [...first.topics, ...second.topics].map(({ name }) => name),
    Array.from({ length: TWO_PAGES }, (_, at) => `Topic ${String(at + 1).padStart(2, "0")}`),
  );
});

async function coloursIn(file: string, attribute: string) {
  const css = await readFile(new URL(`../design/system/${file}`, import.meta.url), "utf8");
  const found = css.matchAll(new RegExp(`\\[${attribute}="(\\d+)"\\]`, "gu"));

  return [...new Set(Array.from(found, ([, colour]) => Number(colour)))];
}

it("has a style for each Topic and Tag colour, and no more", async () => {
  const topics = Array.from({ length: TOPIC_COLORS }, (_, at) => at);

  assert.deepEqual(await coloursIn("tokens.css", "data-topic"), topics);
  assert.deepEqual(await coloursIn("styles/marker.css", "data-topic"), topics);
  assert.deepEqual(
    await coloursIn("tokens.css", "data-tag"),
    Array.from({ length: HUES }, (_, at) => at),
  );
});
