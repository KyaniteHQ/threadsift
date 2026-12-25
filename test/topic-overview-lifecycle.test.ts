import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { BuiltFromSchema } from "../src/core/contract/topic-overview-contract.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { topicPages, topics } from "../src/core/schema/schema.ts";
import {
  overviewOpened,
  overviewOutdated,
  overviewRemoved,
  overviewStored,
} from "../src/features/wiki/core/topic-overview-lifecycle.ts";
import { overviewRefused } from "../src/features/wiki/core/topic-overview-run.ts";
import { Instance } from "./instance.ts";

type Page = typeof topicPages.$inferSelect;

const BUILT = BuiltFromSchema.parse([{ item: 1, digest: 7 }]);

const WRITTEN: Page = {
  topicId: 1,
  overview: "Text [1]",
  revision: 3,
  builtFrom: BUILT,
  failure: null,
  updatedAt: 1,
};

const PAGES = {
  "no page": null,
  "a written page": WRITTEN,
  "a page whose last run failed": { ...WRITTEN, failure: "timeout" },
  "a page that lost its text": { ...WRITTEN, overview: null },
  "a page that never got a text": {
    ...WRITTEN,
    overview: null,
    revision: 0,
    builtFrom: [],
    failure: "gave-up",
  },
} as const satisfies Readonly<Record<string, Page | null>>;

interface Move {
  readonly event: string;
  readonly send: (db: Database, when: ReturnType<typeof sql>) => BatchItem<"sqlite">;
  readonly after: (page: Page | null) => Partial<Page> | null;
}

const MOVES: ReadonlyArray<Move> = [
  {
    event: "a new run",
    send: (db, when) => overviewOpened(db, 1, when),
    after: (page) => page && { ...page, failure: null },
  },
  {
    event: "a departed Item",
    send: (db, when) => overviewOutdated(db, 1, when),
    after: (page) =>
      page === null || page.overview === null
        ? page
        : { ...page, overview: null, revision: page.revision + 1 },
  },
  {
    event: "the last departed Item",
    send: (db, when) => overviewRemoved(db, 1, when),
    after: () => null,
  },
];

let instance: Instance;

function stored(): PromiseLike<ReadonlyArray<Page>> {
  return instance.core.db.select().from(topicPages).orderBy(topicPages.topicId);
}

const OTHER: Page = { ...WRITTEN, topicId: 2, failure: "timeout" };

async function stage(page: Page | null): Promise<void> {
  await instance.core.db.insert(topicPages).values(page === null ? [OTHER] : [page, OTHER]);
}

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
  await instance.core.db.insert(topics).values([
    { id: 1, key: "one", name: "One" },
    { id: 2, key: "two", name: "Two" },
  ]);
});

afterAll(() => instance.close());

beforeEach(async () => {
  await instance.core.db.delete(topicPages);
});

const CASES = Object.entries(PAGES).map(([name, page]) => ({ name, page }));

describe("a Topic overview changes only as its event says", () => {
  it.each(MOVES.flatMap((move) => CASES.map(({ name, page }) => ({ move, name, page }))))(
    "$move.event on $name",
    async ({ move, page }) => {
      const { db } = instance.core;
      const after = move.after(page);

      await stage(page);
      await db.batch([move.send(db, sql`0`)]);
      assert.deepEqual(await stored(), page === null ? [OTHER] : [page, OTHER]);
      await db.batch([move.send(db, sql`1`)]);
      assert.deepEqual(await stored(), after === null ? [OTHER] : [after, OTHER]);
    },
  );

  it.each(CASES)("a failed run keeps the text of $name", async ({ page }) => {
    const { db } = instance.core;

    await stage(page);
    await overviewRefused(db, 1, "unreachable");

    const [failed, other] = await stored();

    assert.ok(failed !== undefined);
    assert.deepEqual(other, OTHER);
    assert.deepEqual(failed, {
      ...(page ?? { topicId: 1, overview: null, revision: 0, builtFrom: [] }),
      failure: "unreachable",
      updatedAt: page?.updatedAt ?? failed.updatedAt,
    });
  });

  it.each(CASES)("a finished run replaces $name and its failure", async ({ page }) => {
    const { db } = instance.core;
    const next = { topicId: 1, overview: "Next [1]", revision: 4, builtFrom: BUILT };

    await stage(page);
    await overviewStored(db, next);

    const [written, ...others] = await stored();

    assert.ok(written !== undefined && written.updatedAt > 1);
    assert.deepEqual(written, { ...next, failure: null, updatedAt: written.updatedAt });
    assert.deepEqual(others, [OTHER]);
  });
});
