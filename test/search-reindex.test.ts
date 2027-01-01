import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { it } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { searchText } from "../src/core/contract/search-terms.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { items } from "../src/core/schema/schema.ts";
import { rebuildSearch } from "../src/features/item/core/search-reindex.ts";
import { fetchedPartWrites } from "../src/features/item/core/search.ts";
import { itemTextAt, movedToFile, postTextKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { tickedAt } from "./library-fixtures.ts";
import { ARTICLE, indexed, published, storedItem } from "./reading-fixtures.ts";
import { afterEachBatch, whileHeld } from "./restore-fixtures.ts";

const LINKED = "Read [the plan](https://example.org/zebra) about tulips.";

const LONG = "Lead words of the file.\n\n" + (LINKED + "\n\n").repeat(20_000);

const START = Date.now();

const LATER = START + 16 * MINUTE_MS;

const RowSchema = z.object({ item: z.number(), body: z.string(), folded: z.string() });

const StepReadSchema = z.tuple([
  z.array(z.object({ value: z.string() })),
  z.tuple([z.object({ begins: z.boolean() })]),
  z.array(z.object({ body: z.string() })),
]);

const textRows = (instance: Instance) =>
  instance.database.rows(
    RowSchema,
    "select item_id as item, body, folded from search_parts where kind = 'post-text' order by item_id, id",
  );

const stateOf = (instance: Instance) =>
  instance.database
    .rows(
      z.object({ task: z.string() }),
      "select task from scheduled_runs where task like 'search-index/%' order by task",
    )
    .map(({ task }) => task.slice(task.lastIndexOf("/") + 1));

type AfterRead = (instance: Instance) => Promise<void> | void;

async function library(t: TestContext) {
  const started: Array<Instance> = [];
  let afterRead: AfterRead | null = null;

  const instance = await Instance.start({
    wrapDatabase: (db) =>
      afterEachBatch(db, async (answer) => {
        const [running] = started;
        const run = afterRead;

        if (run === null || running === undefined || !StepReadSchema.safeParse(answer).success) {
          return;
        }

        afterRead = null;
        await run(running);
      }),
  });

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  started.push(instance);

  const { db } = instance.core;
  const article = await storedItem(db, { postText: LINKED });
  const reddit = await storedItem(db, { source: "reddit", kind: "reddit-post", postText: LINKED });
  const filed = await storedItem(db, { postText: null });
  const last = await storedItem(db, { postText: LINKED + " Last." });

  await indexed(instance);
  await movedToFile(instance, filed, LONG);

  const built = textRows(instance);

  instance.database.exec("delete from search_parts where kind = 'post-text'");
  for (const { item, body } of built) {
    instance.database.exec(
      "insert into search_parts (item_id, kind, body, folded) values (?, 'post-text', ?, ?)",
      item,
      body,
      searchText(body),
    );
  }

  return {
    instance,
    ids: { article, reddit, filed, last },
    built,
    old: textRows(instance),
    once: (run: AfterRead) => {
      afterRead = run;
    },
    run: (now = LATER) => rebuildSearch(instance.core, now),
  };
}

const found = async (instance: Instance, query: string) => {
  const { items: listed } = await instance.read(
    "GET",
    "/api/v1/items?q=" + query,
    ItemListResponseSchema,
  );

  return new Map(listed.map(({ id, excerpt }) => [id, excerpt]));
};

it("indexes the stored Items again 15 minutes after the first tick of the build, once", async (t) => {
  const { instance, ids, built, old } = await library(t);
  itemTextAt(instance, ids.filed, postTextKey(99));
  assert.notDeepEqual(old, built);
  assert.equal((await found(instance, "zebra")).size, 4);

  await tickedAt(instance, START);
  await tickedAt(instance, START + 14 * MINUTE_MS);
  assert.deepEqual(textRows(instance), old);
  assert.deepEqual(stateOf(instance), ["seen"]);

  await tickedAt(instance, LATER);
  assert.deepEqual(textRows(instance), built);
  assert.deepEqual(stateOf(instance), ["done"]);

  const byAddress = await found(instance, "zebra");

  assert.deepEqual(
    [ids.article, ids.reddit, ids.last].map((id) => byAddress.has(id)),
    [false, true, false],
  );
  assert.equal((await found(instance, "tulips")).get(ids.filed), "Lead words of the file.");

  instance.database.exec("delete from search_parts where item_id = ?", ids.article);
  await tickedAt(instance, LATER + 20 * MINUTE_MS);
  assert.deepEqual(stateOf(instance), ["done"]);
  assert.ok(textRows(instance).every(({ item }) => item !== ids.article));
});

it("writes the same rows as a fetch and as the search step of a Restore", async (t) => {
  const { instance, ids, built, run } = await library(t);
  const { db } = instance.core;
  const fetched = await storedItem(db, { postText: null });

  await published(instance, fetched, { ...ARTICLE, postText: LONG }, LONG);

  const own = (rows: typeof built, id: number) =>
    rows.filter(({ item }) => item === id).map(({ body, folded }) => ({ body, folded }));
  const fromFetch = own(textRows(instance), fetched);

  assert.ok(fromFetch.length > 1);
  await run(START);
  await run();
  assert.deepEqual(own(textRows(instance), ids.filed), fromFetch);
  await indexed(instance);
  assert.deepEqual(own(textRows(instance), ids.article), own(built, ids.article));
});

it("goes on behind the last finished step when a step dies", async (t) => {
  const { instance, ids, built, old, once, run } = await library(t);
  const rowsOf = (rows: typeof old, of: ReadonlyArray<number>) =>
    rows.filter(({ item }) => of.includes(item));

  await run(START);
  once(() => {
    once(() => {
      throw new Error("the step dies");
    });
  });
  await assert.rejects(run(), /the step dies/u);

  const done = [ids.article, ids.reddit];
  const ahead = [ids.filed, ids.last];

  assert.deepEqual(rowsOf(textRows(instance), done), rowsOf(built, done));
  assert.deepEqual(rowsOf(textRows(instance), ahead), rowsOf(old, ahead));

  await run();
  assert.deepEqual(textRows(instance), built);
});

it("rests while a Restore holds the library", async (t) => {
  const { instance, old, built, run } = await library(t);

  await whileHeld(instance, async () => {
    await run(START);
    assert.deepEqual(stateOf(instance), []);
  });
  await run(START);
  await whileHeld(instance, () => run());
  assert.deepEqual(textRows(instance), old);

  await run();
  assert.deepEqual(textRows(instance), built);
});

it.for<readonly [string, (instance: Instance, id: number) => Promise<void> | void]>([
  [
    "the text of an Item was withdrawn",
    async ({ core: { db } }, id) => {
      const at = eq(items.id, id);

      await db.batch([
        db.update(items).set({ postText: null }).where(at),
        ...fetchedPartWrites(db, at, { source: "article", postText: null }),
      ]);
    },
  ],
  [
    "a finished Restore put another library in its place",
    ({ database }) => {
      database.exec("update database_identity set value = 'another'");
    },
  ],
  ["another tick was faster", ({ core }) => rebuildSearch(core, LATER)],
])("writes nothing when %s between its read and its write", async ([, change], t) => {
  const { instance, ids, once, run } = await library(t);
  let after: ReturnType<typeof textRows> = [];

  await run(START);
  once(async (running) => {
    await change(running, ids.article);
    after = textRows(running);
  });
  await run();
  assert.ok(after.length > 0);
  assert.deepEqual(textRows(instance), after);
});
