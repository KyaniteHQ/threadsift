import assert from "node:assert/strict";
import { it } from "node:test";

import { fileRouteOf } from "../src/core/contract/file-keys.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { digests, highlights, media, notes, topics } from "../src/core/kernel/schema.ts";
import { pageAfter, pageOf } from "./highlights-page-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { TARGETS, storedItem } from "./reading-fixtures.ts";

type Database = Instance["core"]["db"];

const KEYS = { second: "items/1/second.png", first: "items/1/first.png", avatar: "items/1/a.png" };

const PICTURE = { url: fileRouteOf(KEYS.first), alt: "A cat on a shelf" };

const stored = { kind: "image", outcome: "stored", contentType: "image/png", size: 1 } as const;

async function digested(db: Database, topicId: number | null, title: string): Promise<number> {
  const itemId = await storedItem(db, { topicId });

  await db.insert(digests).values({
    itemId,
    title,
    summary: "A line.",
    keyPoints: ["A point."],
    generation: 0,
    createdAt: 1,
  });

  return itemId;
}

async function kept(db: Database, itemId: number, count: number): Promise<void> {
  await inOrder(
    Array.from({ length: count }, (_, at) => at),
    async (at) => {
      await db.insert(highlights).values({
        itemId,
        exact: `Passage ${String(at)}`,
        prefix: "",
        suffix: "",
        hint: 0,
        createdAt: at + 1,
        status: "attached",
        start: 0,
      });
    },
  );
}

async function filled(db: Database) {
  const [topic] = await db
    .insert(topics)
    .values({ key: "home servers", name: "Home Servers" })
    .returning({ id: topics.id });

  assert.ok(topic);

  const pictured = await digested(db, topic.id, "With pictures");
  const plain = await digested(db, topic.id, "Without a picture");
  const loose = await storedItem(db, { title: "Without a Topic" });

  await db.insert(media).values([
    { ...stored, itemId: pictured, sourceUrl: "b", position: 2, fileKey: KEYS.second },
    {
      ...stored,
      itemId: pictured,
      sourceUrl: "a",
      position: 1,
      fileKey: KEYS.first,
      alt: PICTURE.alt,
    },
    {
      ...stored,
      itemId: plain,
      sourceUrl: "c",
      position: 0,
      fileKey: KEYS.avatar,
      role: "author-picture",
    },
    {
      itemId: plain,
      kind: "image",
      sourceUrl: "d",
      position: 1,
      outcome: "failed",
      reason: "file-missing",
    },
  ]);

  return { pictured, plain, loose };
}

for (const target of TARGETS) {
  it(`${target.name} gives each Item of a Topic page and each entry of Highlights the picture that the library shows for the Item, and each entry the key of the Item's Topic`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const { pictured, plain, loose } = await filled(db);
    const pictures = { [pictured]: PICTURE, [plain]: null, [loose]: null };

    await kept(db, pictured, 51);
    await kept(db, loose, 1);
    await db
      .insert(notes)
      .values({ itemId: plain, body: "Mine", revision: 1, createdAt: 99, updatedAt: 99 });

    const { items } = await instance.read("GET", topicApiPath("home servers"), TopicPageSchema);

    assert.deepEqual(Object.fromEntries(items.map(({ id, image }) => [id, image])), {
      [pictured]: PICTURE,
      [plain]: null,
    });

    const first = await pageOf(instance);

    assert.ok(first.next !== null);

    const entries = [...first.entries, ...(await pageAfter(instance, first.next)).entries];

    assert.equal(entries.length, 53);
    assert.deepEqual(
      entries.map(({ date }) => date),
      entries.map(({ date }) => date).toSorted((a, b) => b - a),
    );

    for (const { item } of entries) {
      assert.deepEqual(item.image, pictures[item.id]);
      assert.equal(item.topicKey, item.id === loose ? null : "home servers");
    }

    const listed = await Promise.all([pictured, plain, loose].map((id) => instance.detail(id)));

    assert.deepEqual(Object.fromEntries(listed.map(({ id, image }) => [id, image])), pictures);
  });
}
