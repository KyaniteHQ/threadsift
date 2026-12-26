import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { cleanExports } from "../src/features/backup/core/export-cleanup.ts";
import { Instance } from "./instance.ts";

const SLICE_CAN_WRITE_MS = 12 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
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
        "insert into exports (id, state, created_at, finished_at, updated_at) values (?, ?, 1, ?, ?)",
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
