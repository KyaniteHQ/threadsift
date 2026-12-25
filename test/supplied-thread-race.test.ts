import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { threadSupplied } from "../src/features/item/core/supplied-publish.ts";
import { parseXThread } from "../src/features/x/core/x-thread.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { thread } from "./x-thread-fixtures.ts";
import { filedXItem, itemRows } from "./x-withdraw-fixtures.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_070_000n;

const HIGHLIGHT =
  "insert into highlights (id, item_id, exact, prefix, suffix, hint, created_at, status, start) values (99, 1, 'own words', 'The ', ' of', 4, 1, 'attached', 4)";

it("reads the Highlights again when one is made while a sent thread is compared with the saved one, and leaves another Item alone", async () => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const { itemId, id } = await fullXItem(instance, POST);

    const { itemId: beside } = await fullXItem(instance, POST + 50n);

    await filedXItem(instance, itemId);

    const untouched = itemRows(instance, beside);

    const { database } = instance;
    const { db, files } = instance.core;
    let reads = 0;
    const parsed = parseXThread(JSON.stringify(thread([], { id, text: "Other words." })), id);

    assert.ok(parsed.kind !== "refused");

    const address = `https://x.com/someone/status/${id}`;
    const published = await threadSupplied(
      {
        db,
        files: {
          ...files,
          get: (key) => {
            reads += 1;
            if (reads === 1) database.exec(HIGHLIGHT);

            return files.get(key);
          },
        },
      },
      { ...parseLink(address), address, addedByToken: null },
      parsed.thread,
      { supplied: { kind: "keep" }, requires: sql`1` },
    );

    assert.deepEqual(published, { kind: "published", created: false });
    assert.ok(reads > 1);
    assert.deepEqual(itemRows(instance, beside), untouched);
    assert.equal(database.rowCount("highlights", "id = 99 and status = 'gone'"), 1);
  } finally {
    await instance.close();
  }
});

it("says that a sent thread made a new Item only the first time", async () => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const id = String(POST);
    const address = `https://x.com/someone/status/${id}`;
    const parsed = parseXThread(JSON.stringify(thread([], { id })), id);

    assert.ok(parsed.kind !== "refused");

    const sent = () =>
      threadSupplied(
        instance.core,
        { ...parseLink(address), address, addedByToken: null },
        parsed.thread,
        { supplied: { kind: "keep" }, requires: undefined },
      );

    assert.deepEqual(await sent(), { kind: "published", created: true });
    assert.deepEqual(await sent(), { kind: "published", created: false });
  } finally {
    await instance.close();
  }
});
