import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { unreferenced } from "../src/core/kernel/item-file-objects.ts";
import { holdLibrary, releaseLibrary } from "./restore-fixtures.ts";
import { fresh } from "./restore-generation-fixtures.ts";

it("keeps a legacy file under a hold while allowing withdrawal of a disjoint object", async (t) => {
  const target = await fresh(t);
  const keys = ["items/1/post-1-0.md", "objects/1/1-" + "1".repeat(32)];
  holdLibrary(target, "running", null);
  assert.deepEqual(await unreferenced(target.core.db, keys), keys.slice(1));
  releaseLibrary(target);
  assert.deepEqual(await unreferenced(target.core.db, keys), keys);
});

it("resumes a second page of orphan objects and removes temporary names left after a crash", async (t) => {
  const target = await fresh(t);
  const { files } = target.core;
  const keys = Array.from(
    { length: 101 },
    (_, index) => "objects/1/1-" + index.toString(16).padStart(32, "0"),
  );
  await Promise.all(keys.map((key) => files.put(key, new Uint8Array([5]))));
  writeFileSync(
    join(dirname(target.databaseFile), "data/files/objects/1/.tmp-abcdef-1-" + "f".repeat(32)),
    new Uint8Array([5]),
  );
  assert.equal((await listedKeys(files, "objects/")).length, 102);
  await cleanFiles(target.core);
  assert.equal((await listedKeys(files, "objects/")).length, 2);
  await cleanFiles(target.core);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
});
