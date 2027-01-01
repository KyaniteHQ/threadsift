import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import type { TestContext } from "vitest";

import { itemRevisions, items } from "../src/core/schema/schema.ts";
import type { MediaRowValue } from "../src/features/item/core/article-images.ts";
import { publishFetched } from "../src/features/item/core/item-publish.ts";
import type { FetchedContent } from "../src/features/item/core/item-publish.ts";
import { searchRebuilt } from "../src/features/item/core/search-rebuilt.ts";
import { Instance } from "./instance.ts";

type Database = Instance["core"]["db"];

interface Target {
  readonly instance: Instance;
}

export async function container(t: TestContext): Promise<Target> {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return { instance };
}

export async function storedItem(
  db: Database,
  columns: Readonly<Partial<typeof items.$inferInsert>> = {},
): Promise<number> {
  const address = `https://reading.invalid/${crypto.randomUUID()}`;
  const [row] = await db
    .insert(items)
    .values({
      source: "article",
      kind: "article",
      normalizedUrl: address,
      originalUrl: address,
      savedAt: 1,
      postText: "Text.",
      ...columns,
    })
    .returning({ id: items.id });

  assert.ok(row);

  return row.id;
}

export async function storedVersions(db: Database, id: number) {
  const [row] = await db
    .select({
      generation: items.generation,
      revision: itemRevisions.revision,
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, id));

  assert.ok(row);

  return row;
}

export async function indexed({ core }: Instance, which = sql`1`): Promise<void> {
  const rebuilt = await searchRebuilt(core, which);
  const [first, ...rest] = rebuilt?.writes ?? [];

  assert.ok(first !== undefined, "the search index is built again over the stored Items");
  await core.db.batch([first, ...rest]);
}

export async function opens(instance: Instance, id: number): Promise<void> {
  const { status } = await instance.send("PUT", `/api/items/${String(id)}/opened`);

  assert.equal(status, 204);
}

type Found = Extract<FetchedContent["concluded"], { status: "ok" }>["found"];

export const ARTICLE = {
  kind: "article",
  postText: "Other words.",
  postedAt: null,
  images: [],
  url: "https://reading.invalid/other",
} as const satisfies Found["content"];

export async function published(
  { core }: Instance,
  itemId: number,
  content: Found["content"],
  postText: string | null = null,
  images: ReadonlyArray<MediaRowValue> = [],
) {
  const { writes } = await publishFetched(
    core,
    {
      itemId,
      address: "https://page.test/",
      link: { source: "other", originalUrl: ARTICLE.url },
    },
    {
      concluded: {
        status: "ok",
        found: { title: "Fetched", author: null, community: null, content },
      },
      columns: { postText, postTextKey: null },
      images,
      files: { written: [], superseded: [] },
      supplied: null,
    },
  );
  const [first, ...rest] = writes;

  assert.ok(first !== undefined);
  await core.db.batch([first, ...rest]);
}
