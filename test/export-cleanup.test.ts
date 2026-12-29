import assert from "node:assert/strict";

import { it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { DAY_MS } from "../src/core/contract/time-units.ts";
import { removeRetiredExportFiles } from "../src/core/export-runs/export-removal.ts";
import { cleanExports } from "../src/features/backup/core/export-cleanup.ts";
import { Instance } from "./instance.ts";
import { holdLibrary, whileHeld } from "./restore-fixtures.ts";

const SLICE_CAN_WRITE_MS = 12 * 60_000;
const SOON_MS = 30_000;

const RUNS = [
  { id: 1, state: "failed", ended: SLICE_CAN_WRITE_MS - SOON_MS },
  { id: 2, state: "failed", ended: SLICE_CAN_WRITE_MS + SOON_MS },
  { id: 3, state: "ready", ended: DAY_MS - SOON_MS },
];

it("keeps the files of a failed Export until its last slice can no longer write, and of a ready one for a day", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  const { files } = instance.core;
  const now = Date.now();

  await Promise.all(
    RUNS.map(async ({ id, state, ended }) => {
      instance.database.exec(
        "insert into exports (id, state, created_at, finished_at, updated_at, tally, changes_from) values (?, ?, 1, ?, ?, '{}', 0)",
        id,
        state,
        now - ended,
        now - ended,
      );
      await files.put(`exports/${String(id)}/part-1-1`, new Uint8Array(1));
    }),
  );
  await cleanExports(instance.core);

  assert.deepEqual(
    instance.database.rows(
      z.object({ id: z.number(), state: z.string() }),
      "select id, state from exports order by id",
    ),
    [
      { id: 1, state: "failed" },
      { id: 2, state: "expired" },
      { id: 3, state: "ready" },
    ],
  );
  assert.deepEqual((await files.list("exports/", null, 10)).keys, [
    "exports/1/part-1-1",
    "exports/3/part-1-1",
  ]);

  instance.database.exec("update exports set finished_at = ? where id = 3", now - DAY_MS - SOON_MS);
  await cleanExports(instance.core);
  assert.deepEqual((await files.list("exports/", null, 10)).keys, ["exports/1/part-1-1"]);
});

const StateSchema = z.object({ state: z.string() });

async function storedExport(t: TestContext, state: string, failure: string | null) {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  instance.database.exec(
    "insert into exports (id, state, failure, created_at, updated_at, tally, changes_from) values (1, ?, ?, 1, ?, '{}', 0)",
    state,
    failure,
    Date.now(),
  );
  await instance.core.files.put("exports/1/part-1-1", new Uint8Array(1));

  return {
    instance,
    shown: async () => [
      instance.database.rows(StateSchema, "select state from exports")[0]?.state,
      (await instance.core.files.list("exports/", null, 10)).keys.length,
    ],
  };
}

it("finishes a removal that was cut off, and calls no Export expired while its files remain", async (t) => {
  const { instance, shown } = await storedExport(t, "removing", null);
  const { files } = instance.core;
  const failing = vi.spyOn(files, "delete").mockRejectedValueOnce(new Error("The disk is gone"));

  await assert.rejects(cleanExports(instance.core), /The disk is gone/u);
  assert.deepEqual(await shown(), ["removing", 1]);

  failing.mockRestore();
  await cleanExports(instance.core);
  assert.deepEqual(await shown(), ["expired", 0]);
});

it("shows an Export as no longer ready before the first of its files goes", async (t) => {
  const { instance, shown } = await storedExport(t, "ready", null);
  const { files } = instance.core;
  const remove = files.delete.bind(files);
  const before: Array<unknown> = [];

  instance.database.exec("update exports set finished_at = ?", Date.now() - 2 * DAY_MS);
  vi.spyOn(files, "delete").mockImplementation(async (keys) => {
    before.push(await shown());

    return remove(keys);
  });
  await cleanExports(instance.core);
  assert.deepEqual(before, [["removing", 1]]);
  assert.deepEqual(await shown(), ["expired", 0]);
});

it("forgets the logged library changes once no Export is running", async (t) => {
  const { instance } = await storedExport(t, "running", null);
  const logged = () => instance.database.rowCount("library_changes");

  instance.database.exec("insert into topics (key, name) values ('logged', 'Logged')");
  await cleanExports(instance.core);
  assert.ok(logged() > 0);

  instance.database.exec("update exports set state = 'ready', finished_at = ?", Date.now());
  await cleanExports(instance.core);
  assert.equal(logged(), 0);
});

it("deletes the files of an Export that held a withdrawn X post, but none once a Restore holds the library", async (t) => {
  const { instance, shown } = await storedExport(t, "failed", "x-post-removed");
  const { files } = instance.core;

  await whileHeld(instance, () => removeRetiredExportFiles(instance.core));
  assert.deepEqual(await shown(), ["failed", 1]);

  const list = files.list.bind(files);
  const listing = vi.spyOn(files, "list").mockImplementationOnce(async (...args) => {
    const page = await list(...args);

    holdLibrary(instance, "running", null);

    return page;
  });

  await removeRetiredExportFiles(instance.core);
  listing.mockRestore();
  assert.deepEqual(await shown(), ["failed", 1]);

  instance.database.exec("delete from restores");
  await removeRetiredExportFiles(instance.core);
  assert.deepEqual(await shown(), ["failed", 0]);
});
