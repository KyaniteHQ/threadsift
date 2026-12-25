import assert from "node:assert/strict";

import { eq, ne, sql } from "drizzle-orm";
import { it } from "vitest";

import type { Database } from "../src/core/kernel/database.ts";
import { items, searchParts } from "../src/core/schema/schema.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { notePartWrites } from "../src/features/item/core/search.ts";
import { savedLibrary } from "./export-restore-fixtures.ts";
import { restoredDone, uploadedRestore, watchedSearchSteps } from "./restore-fixtures.ts";
import { fresh, savedX } from "./restore-generation-fixtures.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

const wholeParts = (db: Database) =>
  db
    .select({
      item: searchParts.itemId,
      kind: searchParts.kind,
      body: sql<string>`hex(${searchParts.body})`,
    })
    .from(searchParts)
    .where(ne(searchParts.kind, "post-text"))
    .orderBy(searchParts.itemId, searchParts.kind, searchParts.body);

it("restores a file-backed Item and more Items than one guard holds on D1 and R2", async (t) => {
  const { target, refresh } = await workerRestore(t);
  const steps: Array<ReadonlyArray<number>> = [];
  watchedSearchSteps(target.core.db, (ids) => {
    steps.push(ids);
  });
  const source = await fresh(t);
  const { highlightedId, ids } = await savedLibrary(source, {
    inlineText: 3,
    linkOnly: 18,
    fileText: 0,
  });
  const body = "sun\u0000moon";
  await source.core.db.batch([
    source.core.db.run(sql`update notes set body = ${body}`),
    ...notePartWrites(source.core.db, eq(items.id, highlightedId), body),
  ]);
  const { zip, key, id: itemId } = await savedX(source);
  const id = await uploadedRestore(target, zip);
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await restoredDone(target);
  assert.deepEqual(steps, [ids, [itemId]]);
  await refresh();
  assert.equal((await target.detail(itemId)).postText, key);
  assert.equal((await listedKeys(target.core.files, "objects/")).length, 1);
  const restored = await wholeParts(target.core.db);
  assert.deepEqual(
    restored.filter(({ item }) => item !== itemId),
    await wholeParts(source.core.db),
  );
});
