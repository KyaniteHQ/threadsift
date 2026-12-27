import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { FILE_LIST_LIMIT } from "../src/core/contract/file-keys.ts";
import type { FilePage } from "../src/core/kernel/file-store.ts";
import { itemFileObjects, restoreRuns } from "../src/core/schema/schema.ts";
import { deleteMatching, listedKeys, removeUnder } from "../src/core/stored-files/file-pages.ts";
import {
  abandonedObjects,
  copiesOf,
  resolvedFile,
  unreferenced,
} from "../src/core/stored-files/item-file-objects.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const KEY = "items/1/post-1-0.md";
const SIZES = { bytes: 1, parts: 1, partBytes: 1, createdAt: 1, updatedAt: 1 };

const objectId = (at: number) => String(at).padStart(32, "0");

const objectAt = (restoreId: number, id: number) =>
  `objects/1/${String(restoreId)}-${objectId(id)}`;

describe("where the file of an Item is after a Restore", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const restore = async (wrote = true) => {
    const { db } = stored;
    const [run] = await db
      .insert(restoreRuns)
      .values({ ...SIZES, state: "uploading", partManifest: "{}" })
      .returning({ id: restoreRuns.id });

    assert.ok(run !== undefined);

    const { id } = run;

    await db
      .update(restoreRuns)
      .set({ state: "running", phase: "generation-check", generationFiles: true })
      .where(eq(restoreRuns.id, id));
    await db
      .update(restoreRuns)
      .set({ state: "done", phase: "generation-finish", wrote, finishedAt: 1 })
      .where(eq(restoreRuns.id, id));

    return id;
  };

  const copy = (restoreId: number, id: number, key = KEY, absent = false) =>
    stored.db
      .insert(itemFileObjects)
      .values({ id: objectId(id), restoreId, key, absent, published: true });

  const placeOf = async (key: string) => {
    const [row] = await stored.db.select({ at: resolvedFile(sql`${key}`) }).from(sql`(select 1)`);

    return row?.at;
  };

  it("is the copy of the newest Restore that wrote, and its own place for a file saved later", async () => {
    const first = await restore();

    await copy(first, 1);

    const second = await restore();

    await copy(second, 2);
    await restore(false);

    assert.equal(await placeOf(KEY), objectAt(second, 2));
    assert.equal(await placeOf("items/1/img-9-0-1.png"), "items/1/img-9-0-1.png");
  });

  it("is nowhere for a file that the Export did not hold", async () => {
    await copy(await restore(), 1, KEY, true);

    assert.equal(await placeOf(KEY), null);
  });

  it("is looked up for one Item, not for another whose id starts with the same digits", async () => {
    const run = await restore();

    await copy(run, 1);
    await copy(run, 2, "items/10/post-1-0.md");
    await copy(run, 3, "items/19/post-1-0.md");

    assert.deepEqual(
      (await copiesOf(stored.db, 1)).map(({ key }) => key),
      [KEY],
    );
  });

  it("is not free to delete while a Restore of an older format writes there", async () => {
    assert.deepEqual(await unreferenced(stored.db, [KEY]), [KEY]);
    await stored.db.insert(restoreRuns).values({ ...SIZES, state: "running", phase: "tables" });
    assert.deepEqual(await unreferenced(stored.db, [KEY]), []);
  });

  it("is cleaned up a page at a time, also when a page holds files still in use", async () => {
    const { db } = stored;
    const run = await restore();

    await storedItem(db, { postText: null, postTextKey: KEY });
    await copy(run, 1);
    await copy(run, 2, "items/1/old-a.png");
    await copy(run, 3, "items/1/old-b.png");

    const first = await abandonedObjects(db, null, 2);
    const second = await abandonedObjects(db, first?.cursor ?? null, 2);

    assert.deepEqual(
      [first, second].map((page) => page?.rows.map(({ key }) => key)),
      [["items/1/old-a.png"], ["items/1/old-b.png"]],
    );
    assert.deepEqual([first?.cursor, second?.cursor], [objectId(2), null]);
  });
});

describe("the pages of a file store", () => {
  const PAGES = 3;
  const MANY_PAGES = 10_000;

  const store = (pages = PAGES) => {
    const deleted: Array<string> = [];

    return {
      deleted,
      list: (_prefix: string, cursor: string | null, limit: number): Promise<FilePage> => {
        const at = cursor === null ? 0 : Number(cursor);

        assert.equal(limit, FILE_LIST_LIMIT);

        return Promise.resolve({
          keys: [`${String(at)}-keep`, `${String(at)}-drop`],
          cursor: at + 1 < pages ? String(at + 1) : null,
        });
      },
      delete: (keys: ReadonlyArray<string>) => {
        deleted.push(...keys);

        return Promise.resolve();
      },
    };
  };

  it("are all read", async () => {
    assert.equal((await listedKeys(store(), "")).length, 2 * PAGES);
  });

  it("are all read in order, however many there are", async () => {
    const keys = await listedKeys(store(MANY_PAGES), "");

    assert.equal(keys.length, 2 * MANY_PAGES);
    assert.deepEqual(
      [keys[0], keys[1], keys[2], keys.at(-1)],
      ["0-keep", "0-drop", "1-keep", `${String(MANY_PAGES - 1)}-drop`],
    );
  });

  it("are searched to the last one, also after a page without a file to delete", async () => {
    const files = store();

    await deleteMatching(files, "", (keys) =>
      Promise.resolve(keys.filter((key) => key === "2-drop")),
    );
    assert.deepEqual(files.deleted, ["2-drop"]);
  });

  it("are all searched for files to delete, and only the deleted ones are counted", async () => {
    const files = store();
    const count = await deleteMatching(files, "", (keys) =>
      Promise.resolve(keys.filter((key) => key.endsWith("drop"))),
    );

    assert.equal(count, PAGES);
    assert.deepEqual(files.deleted, ["0-drop", "1-drop", "2-drop"]);
  });

  it("are all removed, also when the first page holds no key", async () => {
    const held = new Set(["a", "b"]);

    await removeUnder(
      {
        list: (_prefix, cursor) =>
          Promise.resolve(
            cursor === null ? { keys: [], cursor: "next" } : { keys: [...held], cursor: null },
          ),
        delete: (keys) => {
          for (const key of keys) held.delete(key);

          return Promise.resolve();
        },
      },
      "",
    );

    assert.deepEqual([...held], []);
  });
});
