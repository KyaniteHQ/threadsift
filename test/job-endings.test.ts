import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { claimNextDue, executeClaimed } from "../src/core/compose/jobs.ts";
import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { openedExport } from "../src/core/export-runs/export-state.ts";
import { jobEngine } from "../src/core/jobs/job-engine.ts";
import { defineJob } from "../src/core/jobs/job-spec.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { downloadedZip } from "./export-restore-fixtures.ts";
import { notesOf } from "./file-store-fixtures.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { paste, until } from "./library-fixtures.ts";
import { entriesOf } from "./zip-fixtures.ts";

const JOB = 9000;

describe("a job that another runner took over, or that was given up, leaves nothing behind", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const runningExport = async (attempts: number) => {
    const { db } = instance.core;

    await db.batch(openedExport(db, Date.now()));
    instance.database.script(`
      insert into jobs (id, kind, export_id, state, attempts, next_attempt_at, claim_expires, stale_requeues)
        values (${String(JOB)}, 'export', 1, 'running', ${String(attempts)}, 1, ${String(Date.now() + HOUR_MS)}, 0);
    `);
  };

  const claimedAfter = async (hours: number) => {
    const later = Date.now() + hours * HOUR_MS;
    const job = await atClock(
      () => later,
      () => claimNextDue(instance.core),
    );

    assert.ok(job?.id === JOB, "the Export job is claimed");

    return job;
  };

  const written = () => listedKeys(instance.core.files, exportFilesPrefix(1));

  const parts = () => instance.database.count("select parts as n from exports");

  it("throws away the writes and the files of a run whose job another runner took over", async () => {
    const id = await paste(instance, "exported", { title: "Exported" });

    await runningExport(0);

    const late = await claimedAfter(2);
    const next = await claimedAfter(4);

    await executeClaimed(instance.core, late);
    assert.deepEqual([parts(), await written()], [0, []]);

    await executeClaimed(instance.core, next);
    assert.equal(parts(), 1);

    const status = await until(
      "the Export is ready",
      () => instance.read("GET", "/api/export", ExportStatusSchema),
      ({ state }) => state === "ready",
    );

    assert.equal(status.state, "ready");
    assert.equal((await written()).length, 2 * parts() + 1);
    assert.equal(notesOf(await entriesOf(await downloadedZip(instance, 1)), id).length, 1);
  });

  it("gives up a job that was abandoned three times without running it again", async () => {
    await paste(instance, "exported", { title: "Exported" });
    await runningExport(2);
    await executeClaimed(instance.core, await claimedAfter(2));

    const status = await instance.read("GET", "/api/export", ExportStatusSchema);

    assert.ok(status.state === "failed", status.state);
    assert.equal(status.failure, "gave-up");
    assert.deepEqual(await written(), []);
    assert.equal(jobRow(instance, JOB).state, "done");
  });

  it("runs a Digest job again when the text changed during a last attempt that broke", async () => {
    const { core, database } = instance;
    const itemId = await paste(instance, "changed", { title: "Changed" });
    const changed = () => {
      database.exec("update items set generation = generation + 1 where id = ?", itemId);
    };
    const { executeClaimed: run } = jobEngine({
      ...HANDLERS,
      digest: {
        ...HANDLERS.digest,
        attempt: () => {
          changed();

          return Promise.reject(new Error("The attempt broke"));
        },
      },
    });

    changed();
    vi.spyOn(core.jobs, "enqueue").mockResolvedValue();

    const job = await openJobOfKind(instance, {
      kind: "digest",
      itemId,
      attempts: 2,
      attemptGeneration: generationOf(instance, itemId),
    });

    await run(core, job);
    assert.equal(jobRow(instance, job.id).state, "queued");
    assert.equal(database.rowCount("items", "id = ? and digest_marker is null", itemId), 1);
  });

  it("does the work that follows a job once the job ended, and tells it when another runner had the job", async () => {
    const { core, database } = instance;
    const heard: Array<{ readonly closed: boolean; readonly state: string }> = [];
    const { claimDue, executeClaimed: run } = jobEngine({
      ...HANDLERS,
      proposals: defineJob("proposals", {
        deadlineMs: HOUR_MS,
        attempt: () => Promise.resolve({ writes: [] }),
        afterClosed: (_ports, _job, closed) => {
          heard.push({ closed, state: jobRow(instance, JOB).state });

          return Promise.resolve();
        },
      }),
    });
    const started = async () => {
      const later = Date.now() + 2 * HOUR_MS;

      database.exec("delete from jobs");
      database.exec(
        "insert into jobs (id, kind, state, next_attempt_at, attempts, stale_requeues) values (?, 'proposals', 'queued', ?, 0, 0)",
        JOB,
        later,
      );

      const job = await atClock(
        () => later,
        () => claimDue(core.db, JOB),
      );

      assert.ok(job !== null);

      return job;
    };

    await run(core, await started());

    const late = await started();

    database.exec("update jobs set attempts = attempts + 1");
    await run(core, late);

    assert.deepEqual(heard, [
      { closed: true, state: "done" },
      { closed: false, state: "running" },
    ]);
  });
});
