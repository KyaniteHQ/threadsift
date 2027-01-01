import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, it, vi } from "vitest";
import { z } from "zod";

import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { retiredExports } from "../src/core/export-runs/export-state.ts";
import { runDailyCopy } from "../src/features/backup/core/daily-copy.ts";
import {
  copiedAfter,
  copiesIn,
  copyStatus,
  itemsKept,
  fakeBucket,
  heldOnce,
  instanceCopyingTo,
  libraryCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import { downloadedZip, exportedZip, readyExport } from "./export-restore-fixtures.ts";
import { untilStoredFilesClosed } from "./instance-database.ts";
import { Instance } from "./instance.ts";
import { jobLoopIdle, paste } from "./library-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const GOOD = "removing good";

const NOBODY_LISTENS = "http://127.0.0.1:9";

const JobsSchema = z.object({ export_id: z.number(), n: z.number() });

const jobsPerRun = ({ database }: Instance) =>
  database
    .rows(
      JobsSchema,
      "select export_id, count(*) as n from jobs where kind = 'export' group by export_id order by export_id",
    )
    .map(({ n }) => n);

const ownExport = (instance: Instance) => instance.read("GET", "/api/export", ExportStatusSchema);

describe("a daily copy that something overtakes", () => {
  it("is sent once when the answer to the upload is lost", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    vi.spyOn(console, "error").mockImplementation(() => {});
    bucket.instead = (method, path, body) => {
      if (method !== "PUT") return null;

      bucket.objects.set(path, body);

      return new Response(null, { status: 500 });
    };
    await tickAfter(instance, 0);
    assert.match(await untilCopyEnds(instance), / good$/u);
    assert.equal(bucket.requests.filter((line) => line.startsWith("PUT")).length, 1);
  });

  it("leaves no stored file open when the connection is gone before the upload starts", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const { network } = instance.core;
    const request = network.request.bind(network);

    await paste(instance, "large", { title: "Large" });
    instance.database.exec("update items set post_text = ?", "A long line. ".repeat(100_000));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(network, "request").mockImplementation((url, init) =>
      request(init?.method === "PUT" ? NOBODY_LISTENS : url, init),
    );
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open gave-up");
    await untilStoredFilesClosed(instance.databaseFile);
  });

  it("leaves nothing in the bucket when X removes a post while it is on its way, also when it lands after its deletion and nobody is left to say so", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
    const { db } = instance.core;
    const upload = heldOnce(bucket, "PUT");
    const first = () => copiesIn(instance)[0];

    await tickAfter(instance, 0);
    await upload.reached;

    for (const write of retiredExports(db, Date.now())) await db.batch([write]);

    await tickAfter(instance, HOUR_MS);
    await tickAfter(instance, HOUR_MS);

    const path = bucket.requests.find((line) => line.startsWith("PUT"))?.slice("PUT ".length) ?? "";

    assert.ok(bucket.requests.includes(`DELETE ${path}`));
    bucket.objects.set(path, new Uint8Array(1));
    await tickAfter(instance, HOUR_MS);
    assert.equal(bucket.objects.has(path), false);
    assert.equal(first(), "expired open x-post-removed");
    await tickAfter(instance, DAY_MS);
    assert.equal(first(), "expired removed x-post-removed");
    upload.release();
  });

  it("runs beside the owner's Export in either order, and neither replaces, shows or ends the other", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const { core } = instance;
    const put = core.files.put.bind(core.files);
    let starting: Promise<unknown> | null = null;

    await paste(instance, "kept", { title: "Kept" });

    const files = vi.spyOn(core.files, "put").mockImplementation(async (key, bytes) => {
      starting ??= instance.send("POST", "/api/export");
      await starting;
      await put(key, bytes);
    });

    await Promise.all([runDailyCopy(core, Date.now()), runDailyCopy(core, Date.now())]);
    await jobLoopIdle(instance);
    files.mockRestore();

    const own = await ownExport(instance);

    assert.ok(own.state === "ready", JSON.stringify(own));
    assert.deepEqual(copiesIn(instance), [GOOD]);
    assert.deepEqual(jobsPerRun(instance), [3, 2]);

    await copiedAfter(instance, DAY_MS / 2);
    await copiedAfter(instance, DAY_MS / 2 - MINUTE_MS);
    instance.database.exec("update exports set copy_layout = '' where copy_url is not null");

    const upload = heldOnce(bucket, "PUT");

    await tickAfter(instance, MINUTE_MS / 2);
    await upload.reached;
    assert.deepEqual(await ownExport(instance), own);
    assert.ok((await downloadedZip(instance, own.id)).length > 0);

    const next = await readyExport(instance);

    assert.equal((await instance.send("DELETE", `/api/export?id=${String(next.id)}`)).status, 204);
    upload.release();
    assert.equal(await untilCopyEnds(instance), GOOD);
    assert.equal((await ownExport(instance)).state, "none");
  });

  it("ends when a Restore starts, the owner's ready Export stays, and the restored library is copied at once", async (t) => {
    const source = await Instance.start();

    t.onTestFinished(() => source.close());
    await source.setUp();
    await paste(source, "moved", { title: "Moved" });

    const zip = await exportedZip(source);
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
    const upload = heldOnce(bucket, "PUT");

    await tickAfter(instance, 0);
    await upload.reached;

    await itemsKept(instance, 0);

    const { status } = await readyExport(instance);

    await startedRestore(instance, zip);
    assert.deepEqual(copiesIn(instance), ["failed open cancelled"]);
    upload.release();
    await restoredDone(instance);
    assert.deepEqual(await ownExport(instance), status);
    await jobLoopIdle(instance);
    await copiedAfter(instance, MINUTE_MS);
    assert.deepEqual(copiesIn(instance), ["failed open cancelled", GOOD]);
    assert.equal(bucket.objects.size, 1);
  });

  it("is not shown as the last good one after a Restore brought another library", async (t) => {
    const source = await Instance.start();

    t.onTestFinished(() => source.close());
    await source.setUp();
    await paste(source, "moved", { title: "Moved" });

    const zip = await exportedZip(source);
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);
    assert.deepEqual(copiesIn(instance), [GOOD]);
    await itemsKept(instance, 0);
    bucket.instead = () => new Response(null, { status: 403 });
    await startedRestore(instance, zip);
    await restoredDone(instance);
    await jobLoopIdle(instance);
    await copiedAfter(instance, MINUTE_MS);
    assert.deepEqual(await copyStatus(instance), {
      state: "set-up",
      lastGood: null,
      problem: "refused",
      incompleteItems: [],
      overdue: false,
      undeleted: false,
    });
    assert.equal(bucket.objects.size, 1);
  });

  it("is not finished by another build than the one that started it", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    vi.spyOn(console, "error").mockImplementation(() => {});
    bucket.instead = () => {
      instance.database.exec("update exports set copy_layout = 'of the next build'");

      return new Response(null, { status: 500 });
    };
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open replaced");
    assert.deepEqual(
      bucket.requests.filter((line) => line.startsWith("PUT")),
      [],
    );
  });

  it("is not counted as good, and starts no other, by a build that is older than the database", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
    const upload = heldOnce(bucket, "PUT");

    await tickAfter(instance, 0);
    await upload.reached;
    instance.database.exec("insert into d1_migrations (name) values ('9999_next.sql')");
    upload.release();
    assert.equal(await untilCopyEnds(instance), "failed open replaced");
    await copiedAfter(instance, DAY_MS);
    assert.deepEqual(copiesIn(instance), ["expired removed replaced"]);
    assert.equal(bucket.objects.size, 0);
  });
});

it("adds the copy to a database that holds an Export and its jobs, and lets one Export of each kind live", () => {
  using database = new DatabaseSync(":memory:");
  const apply = (name: string) => {
    database.exec(readFileSync(join(import.meta.dirname, "../migrations", name), "utf8"));
  };
  const opened = (id: number, copy: string) => {
    database.exec(
      `insert into exports (id, state, created_at, updated_at, tally, changes_from${copy === "" ? "" : ", copy_url, copy_layout, copy_state"}) values (${String(id)}, 'ready', 1, 1, '{}', 0${copy})`,
    );
  };

  apply("0000_library.sql");
  opened(1, "");
  database.exec(
    "insert into jobs (kind, export_id, state, attempts, stale_requeues, next_attempt_at) values ('export', 1, 'queued', 0, 0, 1)",
  );
  apply("0001_daily_copy.sql");
  assert.deepEqual(
    {
      ...database
        .prepare(
          "select exports.id, copy_url, copy_state, jobs.state from exports join jobs on export_id = exports.id",
        )
        .get(),
    },
    { id: 1, copy_url: null, copy_state: null, state: "queued" },
  );
  opened(2, ", 'https://s3.invalid/copies/a.zip', 'layout', 'open'");
  assert.throws(() => {
    opened(3, "");
  }, /UNIQUE constraint failed: index 'exports_one_live'/u);
  assert.throws(() => {
    opened(3, ", 'https://s3.invalid/copies/b.zip', 'layout', 'open'");
  }, /exports_one_live/u);
  database.exec("update exports set state = 'expired'");
  assert.throws(() => {
    opened(4, ", 'https://s3.invalid/copies/c.zip', 'layout', null");
  }, /exports_copy_check/u);
});
