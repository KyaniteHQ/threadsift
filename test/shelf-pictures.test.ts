import assert from "node:assert/strict";
import { it } from "node:test";

import { eq } from "drizzle-orm";

import { coverTextOf } from "../src/core/contract/cover-text.ts";
import { fileRouteOf } from "../src/core/contract/file-keys.ts";
import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { OlderSwapResponseSchema } from "../src/core/contract/shelf-contract.ts";
import type { ShelfItem } from "../src/core/contract/shelf-contract.ts";
import {
  digests,
  githubRepos,
  items,
  media,
  threadComments,
  threads,
  topics,
} from "../src/core/kernel/schema.ts";
import type { Instance } from "./instance.ts";
import { TARGETS } from "./reading-fixtures.ts";
import { TODAY, filled, shelf } from "./shelf-fixtures.ts";

type Database = Instance["core"]["db"];

const PHOTO = "items/1/photo.png";

const address = (url: string) => ({ normalizedUrl: url, originalUrl: url });

const LIBRARY = [
  {
    title: "Photographed",
    readingProgress: 30,
    savedAt: TODAY + 3,
    ...address("https://example.com/photographed"),
  },
  {
    title: "A thread",
    source: "reddit",
    kind: "reddit-post",
    community: "selfhosted",
    postText: null,
    savedAt: TODAY,
    ...address("https://www.reddit.com/r/selfhosted/comments/1abcde"),
  },
  {
    title: "A repository",
    source: "github",
    kind: "github-repo",
    postText: null,
    savedAt: TODAY + 1,
    ...address("https://github.com/someone/something"),
  },
  {
    title: null,
    source: "other",
    kind: "link",
    postText: null,
    savedAt: TODAY + 2,
    ...address("https://example.com/link-only"),
  },
  { title: "Older", postText: "Older", ...address("https://example.com/older") },
  { title: "Another", postText: "The first line.", ...address("https://example.com/another") },
] as const;

async function pictured(db: Database) {
  const ids = await filled(db, TODAY, LIBRARY);
  const [photographed = 0, thread = 0, repository = 0, , , another = 0] = ids;
  const [topic] = await db
    .insert(topics)
    .values({ key: "home servers", name: "Home Servers" })
    .returning({ id: topics.id });

  assert.ok(topic);

  await db.update(items).set({ topicId: topic.id }).where(eq(items.id, photographed));
  await db.insert(digests).values(
    [photographed, thread].map((itemId) => ({
      itemId,
      title: "Clean",
      summary: "A line.",
      keyPoints: [],
      generation: 0,
      createdAt: 1,
    })),
  );
  await db.insert(media).values(
    [photographed, another].map((itemId) => ({
      itemId,
      kind: "image" as const,
      sourceUrl: "https://example.com/photo.png",
      position: 0,
      outcome: "stored" as const,
      fileKey: itemId === photographed ? PHOTO : `items/${String(itemId)}/photo.png`,
      contentType: "image/png",
      size: 1,
      alt: "A cat on a shelf",
    })),
  );
  await db.insert(githubRepos).values({
    itemId: repository,
    description: "Keeps one thing in one place.",
    stars: 1,
    topics: [],
  });
  await db.insert(threads).values({ itemId: thread, source: "reddit", generation: 0 });
  await db.insert(threadComments).values({
    itemId: thread,
    source: "reddit",
    generation: 0,
    position: 0,
    id: "a",
    depth: 0,
    kind: "comment",
    body: "It runs on one small box. The rest follows.",
    eligible: true,
    kept: true,
  });

  return { photographed, another };
}

const drawn = ({ id, title, normalizedUrl, image, cover, ...item }: ShelfItem) => ({
  id,
  title,
  normalizedUrl,
  summary: item.summary,
  digestTopic: item.digestTopic,
  digestTopicKey: item.digestTopicKey,
  digestTopicColor: item.digestTopicColor,
  image,
  cover,
});

for (const target of TARGETS) {
  it(`${target.name} shows an Item on the shelf with the picture, the Topic and the Cover it has in the Item list`, async (t) => {
    const { instance } = await target(t);
    const { photographed, another } = await pictured(instance.core.db);
    const { reading, newToday, older } = await shelf(instance);

    assert.ok(reading);
    assert.ok(older);

    const swapped = await instance.read("POST", "/api/shelf/older", OlderSwapResponseSchema, {
      replaces: older.id,
      day: TODAY,
    });
    const shelved = [reading, ...newToday, older, swapped.older];
    const list = await instance.read("GET", "/api/items?view=all", ItemReadResponseSchema);

    assert.deepEqual(
      shelved.map(({ cover }) => cover),
      [
        { kind: "quote", text: "Text." },
        { kind: "place", text: "example.com" },
        { kind: "quote", text: "Keeps one thing in one place." },
        { kind: "quote", text: "It runs on one small box." },
        { kind: "place", text: "example.com" },
        { kind: "quote", text: "The first line." },
      ],
    );
    assert.deepEqual(
      [reading.id, reading.digestTopic, reading.digestTopicKey, reading.image],
      [
        photographed,
        "Home Servers",
        "home servers",
        { url: fileRouteOf(PHOTO), alt: "A cat on a shelf" },
      ],
    );
    assert.equal(swapped.older.id, another);
    assert.deepEqual(
      shelved.map((item) => drawn(item)),
      shelved.map(({ id }) => {
        const listed = list.items.find((item) => item.id === id);

        assert.ok(listed);

        const { normalizedUrl, summary, digestTopic, digestTopicKey, digestTopicColor, image } =
          listed;
        const cover = coverTextOf(listed);

        return {
          id,
          title: listed.shownTitle,
          normalizedUrl,
          summary,
          digestTopic,
          digestTopicKey,
          digestTopicColor,
          image,
          cover,
        };
      }),
    );
  });
}
