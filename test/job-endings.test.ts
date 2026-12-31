import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { claimNextDue, executeClaimed } from "../src/core/compose/jobs.ts";
import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { openedExport } from "../src/core/export-runs/export-state.ts";
import { jobEngine } from "../src/core/jobs/job-engine.ts";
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

  it("runs an Export that was abandoned three times once more 10 minutes later, and then gives it up", async () => {
    const line = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { database } = instance;

    await paste(instance, "exported", { title: "Exported" });
    await runningExport(2);

    const before = Date.now();

    await executeClaimed(instance.core, await claimedAfter(2));
    assert.deepEqual(
      line.mock.calls.map(([text]) => String(text)).filter((text) => text.includes("job-gave-up")),
      [
        JSON.stringify({
          event: "job-gave-up",
          jobId: JOB,
          kind: "export",
          attempts: 3,
          last: "died",
          againInMs: 10 * MINUTE_MS,
        }),
      ],
    );

    const again = database.count("select max(id) as n from jobs");
    const { state, attempts, next_attempt_at: due } = jobRow(instance, again);

    assert.deepEqual([state, attempts, due >= before + 10 * MINUTE_MS], ["queued", 0, true]);
    assert.equal(database.rowCount("exports", "state = 'running'"), 1);
    database.exec(
      "update jobs set state = 'running', attempts = 2, claim_expires = 1 where id = ?",
      again,
    );

    const last = await claimNextDue(instance.core);

    assert.ok(last !== null);
    await executeClaimed(instance.core, last);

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
});
