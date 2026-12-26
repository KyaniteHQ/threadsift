import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { removeObjectsOfRun } from "../src/core/stored-files/file-removal.ts";
import { fresh, restoredVersion, savedText } from "./restore-generation-fixtures.ts";

const RunSchema = z.object({ id: z.number() });

it("deletes the files of a Restore only while it may, and forgets them only with the step that commits", async (t) => {
  const { zip } = await savedText(await fresh(t));
  const target = await fresh(t);

  await restoredVersion(target, zip);

  const [run] = target.database.rows(RunSchema, "select max(id) as id from restores");
  const runId = run?.id ?? 0;
  const { db, files } = target.core;
  const stored = () => listedKeys(files, "objects/");
  const remembered = () => target.database.rowCount("item_file_objects");

  await assert.rejects(
    removeObjectsOfRun(target.core, runId, () => Promise.reject(new Error("The claim is lost"))),
    /The claim is lost/u,
  );
  assert.deepEqual([(await stored()).length, remembered()], [1, 1]);

  const [forgotten] = await removeObjectsOfRun(target.core, runId, () => Promise.resolve());

  assert.ok(forgotten !== undefined);
  assert.deepEqual([(await stored()).length, remembered()], [0, 1]);

  await db.batch([forgotten]);
  assert.equal(remembered(), 0);
  assert.deepEqual(await removeObjectsOfRun(target.core, runId, () => Promise.resolve()), []);
});
