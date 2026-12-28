import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { spacingWaitMs } from "../src/core/contract/reddit-http.ts";
import { DAY_MS, HOUR_MS } from "../src/core/contract/time-units.ts";
import { xChecks } from "../src/core/schema/schema.ts";
import { cleanExports } from "../src/features/backup/core/export-cleanup.ts";
import { restoreCreated } from "../src/features/backup/core/restore-lifecycle.ts";
import { cleanRestoreParts } from "../src/features/backup/core/restore-parts.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { continuedManual } from "../src/features/x/core/x-check-manual.ts";
import { due } from "../src/features/x/core/x-check-slice.ts";
import { checkRow, claimedRun } from "../src/features/x/core/x-check-state.ts";
import type { CheckRow } from "../src/features/x/core/x-check-state.ts";
import { steppedBatch } from "../src/features/x/core/x-check-step.ts";
import { Instance } from "./instance.ts";

const CHECK: CheckRow = {
  id: 1,
  trigger: "schedule",
  run: "before",
  jobName: "threadsift",
  jobId: null,
  state: "claimed",
  startedAt: 0,
  touchedAt: 0,
  endedAt: null,
  slice: "all",
  bound: null,
  ids: 0,
  looked: 0,
  removed: 0,
  refreshed: 0,
  cursor: null,
  downloadedAt: null,
  attempts: 0,
  reservedMicros: 0,
  reservedDay: null,
  balanceMicros: null,
  reason: null,
};

it("starts a new Daily check when the clock was set back after a check that never went on", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  const { db } = instance.core;
  const now = Date.now();
  const ahead = now + DAY_MS;

  await db.insert(xChecks).values({
    id: 1,
    trigger: "schedule",
    run: "before",
    jobName: "threadsift",
    state: "claimed",
    startedAt: ahead,
    touchedAt: ahead,
    slice: "all",
    ids: 0,
    looked: 0,
    removed: 0,
    refreshed: 0,
    attempts: 0,
    reservedMicros: 0,
  });

  assert.equal(due(await checkRow(db, "schedule"), now), true);
  assert.equal(
    await underCheckLease(db, now, (lease) =>
      claimedRun(
        db,
        {
          trigger: "schedule",
          run: "after",
          jobName: "threadsift",
          now,
          ids: 0,
          slice: "all",
          bound: null,
          cursor: null,
          reservedMicros: 0,
          reservedDay: null,
        },
        lease,
      ),
    ),
    "claimed",
  );
});

it.for([
  ["a check by hand that stopped", "manual", { id: 2, jobName: null, state: "running" }, "done"],
  [
    "a Daily check whose job at X never ended",
    "schedule",
    { state: "running", jobId: "1" },
    "failed",
  ],
] as const)("ends %s when the clock was set back", async ([, trigger, open, ended], t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  const { core } = instance;
  const now = Date.now();
  const ahead = now + 2 * DAY_MS;

  await core.db
    .insert(xChecks)
    .values({ ...CHECK, ...open, trigger, startedAt: ahead, touchedAt: ahead });

  const row = await checkRow(core.db, trigger);

  assert.ok(row !== undefined && row !== null);
  await underCheckLease(core.db, now, (lease) =>
    trigger === "manual"
      ? continuedManual(core, row, now, lease)
      : steppedBatch(core, row, now, lease),
  );
  assert.equal((await checkRow(core.db, trigger))?.state, ended);
});

it("keeps a ready Export and an upload that are dated ahead, because nobody knows how old they are", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  const { db, files } = instance.core;
  const ahead = Date.now() + DAY_MS + HOUR_MS;

  instance.database.exec(
    "insert into exports (id, state, created_at, finished_at, updated_at, tally, changes_from) values (1, 'ready', ?, ?, ?, '{}', 0)",
    ahead,
    ahead,
    ahead,
  );
  await files.put("exports/1/part-1-1", new Uint8Array(1));

  vi.useFakeTimers({ toFake: ["Date"], now: ahead });

  const [upload] = await restoreCreated(db, { bytes: 1, parts: 1 });

  vi.useRealTimers();
  assert.ok(upload !== undefined);

  const part = `restores/${String(upload.id)}/part-1-${"e".repeat(32)}`;

  await files.put(part, new Uint8Array(1));
  await cleanExports(instance.core);
  await cleanRestoreParts(instance.core);

  assert.deepEqual((await files.list("exports/", null, 10)).keys, ["exports/1/part-1-1"]);
  assert.deepEqual((await files.list("restores/", null, 10)).keys, [part]);
  assert.equal(instance.database.rowCount("restores", "state = 'uploading'"), 1);
});

it.for([
  ["two days ahead, which only a wrong clock can write", 2 * DAY_MS, true],
  ["later today, so one day is checked once", HOUR_MS, false],
] as const)("answers whether a Daily check is due after one that is dated %s", ([, by, isDue]) => {
  const noon = Date.UTC(2026, 11, 1, 12);
  const row: CheckRow = {
    ...CHECK,
    state: "done",
    startedAt: noon + by,
    touchedAt: noon + by,
    endedAt: noon + by,
  };

  assert.equal(due(row, noon), isDue);
});

it("never waits longer than one gap between two Reddit requests", () => {
  assert.equal(spacingWaitMs(-HOUR_MS), spacingWaitMs(0));
});
