import assert from "node:assert/strict";

import { it } from "vitest";

import { spacingWaitMs } from "../src/core/contract/reddit-http.ts";
import { DAY_MS, HOUR_MS } from "../src/core/contract/time-units.ts";
import { xChecks } from "../src/core/schema/schema.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { due } from "../src/features/x/core/x-check-slice.ts";
import { checkRow, claimedRun } from "../src/features/x/core/x-check-state.ts";
import { Instance } from "./instance.ts";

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
    ids: 0,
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

it("never waits longer than one gap between two Reddit requests", () => {
  assert.equal(spacingWaitMs(-HOUR_MS), spacingWaitMs(0));
});
