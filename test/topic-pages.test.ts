import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";

function digestFor(topic: string, title: string, summary: string): Json {
  return { title, topic, tags: ["notes"], summary, keyPoints: [`${title} in one line`] };
}

const ISTANBUL_ONE = "https://example.com/istanbul/ferries";

const ISTANBUL_TWO = "https://example.com/istanbul/bridges";

const SLASH_TOPIC = "https://example.com/ml/embeddings";

const DOT_TOPIC = "https://example.com/dots/one";

const DOTS_TOPIC = "https://example.com/dots/two";

const TILDE_DOTS_TOPIC = "https://example.com/dots/three";

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

const PAGE = {
  markdown: Array.from({ length: 6 }, () => SENTENCE).join("\n\n"),
  title: "A page",
};

type Row = readonly [string, string, string, string];

async function saveInOrder(
  instance: Instance,
  rows: ReadonlyArray<Row>,
): Promise<Record<string, number>> {
  const [first, ...rest] = rows;

  if (first === undefined) return {};

  const [url, topic, title, summary] = first;

  const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
    url,
    page: PAGE,
    digest: digestFor(topic, title, summary),
  });

  await instance.settledItem(item.id);

  return { [url]: item.id, ...(await saveInOrder(instance, rest)) };
}

describe("a Topic page lists the Items of one Topic with their Summary lines, whichever way the Topic is spelled", () => {
  let instance: Instance;
  const saved: Record<string, number> = {};

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const digests: ReadonlyArray<Row> = [
      [
        ISTANBUL_ONE,
        "İstanbul",
        "Ferries across the Bosphorus",
        "Ferries cross the strait all day.\nThey cost less than a taxi.",
      ],
      [
        ISTANBUL_TWO,
        "istanbul",
        "Bridges over the Bosphorus",
        "Three bridges join the two shores.",
      ],
      [SLASH_TOPIC, "AI/ML", "Embeddings explained", "Embeddings map text to vectors."],
      [DOT_TOPIC, ".", "A single dot", "The Topic is one dot."],
      [DOTS_TOPIC, "..", "Two dots", "The Topic is two dots."],
      [TILDE_DOTS_TOPIC, "~..", "A tilde and two dots", "The Topic is a tilde and two dots."],
    ];

    Object.assign(saved, await saveInOrder(instance, digests));
  });

  after(() => instance.close());

  const page = (key: string) => instance.read("GET", topicApiPath(key), TopicPageSchema);

  it("answers the Topic's Items with their Summary lines, newest saved first", async () => {
    const { topic, items } = await page("istanbul");

    assert.deepEqual(topic, { key: "istanbul", name: "İstanbul", color: 1, itemCount: 2 });
    assert.deepEqual(
      items.map(({ id, title, summary }) => [id, title, summary]),
      [
        [saved[ISTANBUL_TWO], "Bridges over the Bosphorus", "Three bridges join the two shores."],
        [
          saved[ISTANBUL_ONE],
          "Ferries across the Bosphorus",
          "Ferries cross the strait all day.\nThey cost less than a taxi.",
        ],
      ],
    );
  });

  it("gives İstanbul, istanbul and the dotted capital written as I and a combining dot one page", async () => {
    const lower = await page("istanbul");

    assert.deepEqual(await page("İstanbul"), lower);
    assert.deepEqual(await page("I\u0307stanbul"), lower);
    assert.deepEqual(await page("  ISTANBUL "), lower);
  });
});
