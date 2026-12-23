import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { itemRevisions, items, mirrorNotes, vaultSettings } from "../src/core/kernel/schema.ts";
import { publishFetched } from "../src/features/item/core/item-publish.ts";
import type { FetchedContent } from "../src/features/item/core/item-publish.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { Instance } from "./instance.ts";
import type { Answer } from "./instance.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";
import { UNRECORDED_RUN, appliedBy } from "./x-lease-apply.ts";

type Database = Instance["core"]["db"];

interface Target {
  readonly instance: Instance;
  readonly refresh: () => Promise<void>;
}

async function container(t: TestContext): Promise<Target> {
  const instance = await Instance.start();

  t.after(() => instance.close());
  await instance.setUp();

  return { instance, refresh: () => Promise.resolve() };
}

async function worker(t: TestContext): Promise<Target> {
  const { target, refresh } = await workerRestore(t);

  return { instance: target, refresh };
}

export const TARGETS = [container, worker] as const;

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

export const failingStatement = (db: Database) =>
  db.run(sql`insert into items (source) values (null)`);

export async function storedReading(db: Database, id: number) {
  const [row] = await db
    .select({
      percent: items.readingProgress,
      read: items.readToEnd,
      generation: items.generation,
      revision: itemRevisions.revision,
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, id));

  assert.ok(row);

  return row;
}

export async function readingState(db: Database, id: number): Promise<string> {
  const { percent, read } = await storedReading(db, id);
  const state = read || percent === 100 ? "Read" : percent === null ? "Unread" : "Started";

  return percent === null ? state : `${state} ${String(percent)}`;
}

const RefusalSchema = z.object({
  code: z.string().optional(),
  item: z
    .object({
      id: z.number(),
      revision: z.number(),
      readingProgress: z.number().nullable(),
      readToEnd: z.boolean().optional(),
    })
    .optional(),
});

function parsed({ status, body }: Answer) {
  return { status, ...RefusalSchema.parse(JSON.parse(body)) };
}

export async function marked(
  instance: Instance,
  id: number,
  { library, ...mark }: Readonly<{ read: boolean; itemRevision: number; library?: string }>,
) {
  return parsed(
    await instance.send(
      "PUT",
      `/api/items/${String(id)}/read`,
      mark,
      library === undefined ? {} : { [DATABASE_HEADER]: library },
    ),
  );
}

export async function measured(
  instance: Instance,
  id: number,
  {
    library = instance.database.libraryName(),
    revision = 0,
    ...measurement
  }: Readonly<{
    percent: number | null;
    readToEnd?: true;
    revision?: number;
    itemRevision?: number;
    library?: string;
  }>,
) {
  return parsed(
    await instance.send("PUT", `/api/items/${String(id)}/reading-progress`, {
      ...measurement,
      revision,
      database: library,
    }),
  );
}

type Found = Extract<FetchedContent["concluded"], { status: "ok" }>["found"];

export const THREAD = {
  kind: "thread",
  thread: {
    source: "reddit",
    title: "A thread",
    author: "asker",
    community: "science",
    postText: null,
    postedAt: 1,
    reported: 0,
    nodes: [],
    linkedUrl: null,
    postLink: null,
    archivedAt: null,
  },
} as const satisfies Found["content"];

export const REPOSITORY = {
  kind: "github-repo",
  readme: null,
  repository: {
    description: null,
    stars: 1,
    language: null,
    license: null,
    topics: [],
    pushedAt: null,
  },
} as const satisfies Found["content"];

export const ARTICLE = {
  kind: "article",
  postText: "Other words.",
  postedAt: null,
  videos: [],
  images: [],
  url: "https://reading.invalid/other",
} as const satisfies Found["content"];

export async function published(
  { core }: Instance,
  itemId: number,
  content: Found["content"],
  postText: string | null = null,
) {
  const { writes } = await publishFetched(
    core,
    { itemId },
    {
      concluded: {
        status: "ok",
        found: { title: "Fetched", author: null, community: null, content },
      },
      columns: { postText, postTextKey: null },
      images: [],
      files: { written: [], superseded: [] },
      supplied: null,
    },
  );
  const [first, ...rest] = writes;

  assert.ok(first !== undefined);
  await core.db.batch([first, ...rest]);
}

export const vaultOn = (db: Database) =>
  db.insert(vaultSettings).values({ id: 1, mode: "folder", folder: "/nowhere" });

export const queuedNote = (db: Database, id: number) =>
  db.$count(mirrorNotes, sql`kind = 'item' and subject_key = ${id}`);

export function withdrawnByX(instance: Instance, post: string) {
  const now = Date.now();

  return underCheckLease(
    instance.core.db,
    now,
    appliedBy(instance, [{ id: post, action: "delete" }], now, UNRECORDED_RUN),
  );
}

export function storePercent(db: Database, id: number, readingProgress: number) {
  return db.update(items).set({ readingProgress }).where(eq(items.id, id));
}
