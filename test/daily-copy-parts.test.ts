import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { joinedBytes } from "../src/core/contract/encoding.ts";
import { tallyOf } from "../src/core/contract/export-contract.ts";
import { DAY_MS, HOUR_MS } from "../src/core/contract/time-units.ts";
import { retiredExports } from "../src/core/export-runs/export-state.ts";
import { exportRuns } from "../src/core/schema/schema.ts";
import { zipStream } from "../src/features/backup/core/export-download.ts";
import { rangesOf, storedZip } from "../src/features/backup/core/export-zip.ts";
import {
  copiedAfter,
  copiesIn,
  fakeBucket,
  heldOnce,
  libraryCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import type { FakeBucket } from "./copy-bucket-fixtures.ts";
import { Instance } from "./instance.ts";
import { loggedAttempts, requeued } from "./job-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const GOOD = "removing good";

const calls = ({ requests }: FakeBucket) =>
  requests.map((line) => line.slice(0, line.lastIndexOf(" ")));

const sent = (bucket: FakeBucket, call: string) =>
  calls(bucket).filter((made) => made === call).length;

async function firstRun({ core }: Instance) {
  const [run] = await core.db.select().from(exportRuns);

  assert.ok(run !== undefined);

  return run;
}

async function zipOf(instance: Instance): Promise<Uint8Array> {
  const zip = storedZip(await firstRun(instance));
  const chunks: Array<Uint8Array> = [];

  assert.ok(zip !== null);

  for await (const chunk of zipStream(instance.core.files, zip.ranges)) chunks.push(chunk);

  return joinedBytes(chunks);
}

async function largeLibrary(t: TestContext, bucket: FakeBucket, size = 3) {
  const instance = await libraryCopyingTo(t, bucket, size);

  instance.database.exec(
    "update items set post_text = replace(hex(zeroblob(95000)), '00', 'Item ' || id || ' says. ')",
  );

  return instance;
}

function failing(wanted: string, answer: () => Response, times = Number.POSITIVE_INFINITY) {
  let left = times;

  return (call: string) => {
    if (call !== wanted || left === 0) return null;

    left -= 1;

    return answer();
  };
}

const refusal = (status: number) => () => new Response("<Code>Refused</Code>", { status });

describe("a daily copy that is larger than one part", () => {
  it("goes up over several jobs, without a counted try and without a part sent twice, and a Restore brings it back", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await largeLibrary(t, bucket, 6);
    const attempts = loggedAttempts("export");
    let zip = new Uint8Array(0);

    const broken = failing("PART 2", refusal(503), 1);

    bucket.instead = async (call) => {
      if (call === "JOIN") zip = new Uint8Array(await zipOf(instance));

      return broken(call);
    };
    await copiedAfter(instance);
    assert.deepEqual(copiesIn(instance), [GOOD]);
    assert.deepEqual(attempts(), []);
    assert.deepEqual(calls(bucket), [
      "HEAD",
      "CREATE",
      "ABORT",
      "CREATE",
      "HEAD",
      "PART 1",
      "PART 2",
      "HEAD",
      "PART 2",
      "PART 3",
      "HEAD",
      "JOIN",
      "HEAD",
    ]);
    assert.deepEqual(bucket.unsigned, []);

    const [stored] = bucket.objects.values();

    assert.ok(stored !== undefined && Buffer.compare(stored, zip) === 0);
    assert.deepEqual(tallyOf(await firstRun(instance)).held, { items: 6, waitingLinks: 0 });

    const into = await Instance.start();

    t.onTestFinished(() => into.close());
    await into.setUp();
    await startedRestore(into, stored);
    assert.equal((await restoredDone(into)).restored["items"], 6);
  });

  it.for([
    ["the bucket does not know uploads in parts", "CREATE", 501, false],
    ["the key may not abort an upload", "ABORT", 403, false],
    ["the bucket does not know how to abort an upload", "ABORT", 404, false],
    ["the bucket refuses the first part", "PART 1", 403, true],
    ["the bucket always refuses a later part", "PART 2", 400, true],
    ["the bucket refuses to join the parts", "JOIN", 400, true],
  ] as const)(
    "goes up in one request when %s, and leaves no part behind",
    async ([, call, status, sendsParts], t) => {
      const bucket = await fakeBucket(t);
      const instance = await largeLibrary(t, bucket);

      vi.spyOn(console, "error").mockImplementation(() => {});
      bucket.instead = failing(call, refusal(status));
      await tickAfter(instance, 0);
      assert.equal(await untilCopyEnds(instance), GOOD);
      assert.equal(sent(bucket, "PUT"), 1);
      assert.equal(calls(bucket).includes("PART 1"), sendsParts);

      const [path] = bucket.objects.keys();
      const withParts = () =>
        [...bucket.uploads.values()].filter(({ parts }) => parts.size > 0).length;

      bucket.instead = () => null;
      await tickAfter(instance, HOUR_MS);
      assert.equal(withParts(), 0);
      assert.deepEqual([...bucket.objects.keys()], [path]);
      assert.equal(sent(bucket, "DELETE"), 0);
    },
  );

  it.for([
    ["an error", null],
    ["a shorter object", 7],
  ] as const)(
    "is not good when joining the parts is answered with 200 and %s, and one request fails too",
    async ([, bytes], t) => {
      const bucket = await fakeBucket(t);
      const instance = await largeLibrary(t, bucket);

      vi.spyOn(console, "error").mockImplementation(() => {});
      bucket.instead = (call, path) => {
        if (call === "JOIN") {
          if (bytes !== null) bucket.objects.set(path, new Uint8Array(bytes));

          return new Response("  <Error><Code>InternalError</Code></Error>");
        }

        return call === "PUT" ? new Response(null, { status: 500 }) : null;
      };
      await tickAfter(instance, 0);
      assert.equal(await untilCopyEnds(instance), "failed open gave-up");
      assert.equal(sent(bucket, "JOIN"), 2);
      assert.ok(sent(bucket, "PUT") >= 3);
      await tickAfter(instance, HOUR_MS);
      assert.equal(bucket.uploads.size, 0);
    },
  );

  it.for([
    ["the object is there", 1],
    ["the object is there only after the second try", 2],
  ] as const)(
    "is good and not sent again when the answer to joining is lost and %s",
    async ([, joins], t) => {
      const bucket = await fakeBucket(t);
      const instance = await largeLibrary(t, bucket);
      let asked = 0;

      vi.spyOn(console, "error").mockImplementation(() => {});
      bucket.instead = async (call, path) => {
        if (call !== "JOIN") return null;

        asked += 1;

        if (asked < joins) return new Response(null, { status: 500 });

        bucket.objects.set(path, await zipOf(instance));
        bucket.uploads.clear();

        return new Response(null, { status: joins === 1 ? 500 : 404 });
      };
      await tickAfter(instance, 0);
      assert.equal(await untilCopyEnds(instance), GOOD);
      assert.deepEqual([sent(bucket, "JOIN"), sent(bucket, "PUT")], [joins, 0]);
    },
  );

  it.for(["PART 1", "PART 2", "JOIN"])(
    "is whole when the process is cut off at %s and another one goes on",
    async (call, t) => {
      const bucket = await fakeBucket(t);
      const instance = await largeLibrary(t, bucket);
      const cut = heldOnce(bucket, call);
      vi.spyOn(console, "error").mockImplementation(() => {});
      await tickAfter(instance, 0);
      await cut.reached;

      const zip = await zipOf(instance);
      const [job] = instance.database.rows(
        z.object({ id: z.number() }),
        "select id from jobs where state = 'running'",
      );

      assert.ok(job !== undefined);
      requeued(instance, job.id);
      instance.core.jobs.wake();
      assert.equal(await untilCopyEnds(instance), GOOD);
      cut.release();

      const [stored] = bucket.objects.values();

      assert.ok(stored !== undefined && Buffer.compare(stored, zip) === 0);
      assert.equal(bucket.uploads.size, 0);
      assert.equal(sent(bucket, "PUT"), 0);
    },
  );

  it.for([
    ["nothing is refused", "NONE"],
    ["the key may not delete objects", "DELETE"],
  ])(
    "leaves no part behind when X removes a post during the upload, also a late one, and %s",
    async ([, refused], t) => {
      const bucket = await fakeBucket(t);
      const instance = await largeLibrary(t, bucket);
      const { db } = instance.core;
      const upload = heldOnce(bucket, "PART 2");

      vi.spyOn(console, "error").mockImplementation(() => {});
      await tickAfter(instance, 0);
      await upload.reached;

      for (const write of retiredExports(db, Date.now())) await db.batch([write]);

      bucket.instead = failing(String(refused), refusal(403));

      const left = [...bucket.uploads];

      assert.equal(left.length, 1);
      await tickAfter(instance, HOUR_MS);
      assert.equal(bucket.uploads.size, 0);
      bucket.uploads.set(...(left[0] ?? assert.fail()));
      await tickAfter(instance, HOUR_MS);
      assert.equal(bucket.uploads.size, 0);
      assert.notEqual(tallyOf(await firstRun(instance)).upload, undefined);
      await tickAfter(instance, DAY_MS);
      assert.equal(tallyOf(await firstRun(instance)).upload, undefined);
      upload.release();
    },
  );

  it("still deletes the object of an ended copy when the bucket refuses to abort its upload, and aborts once it may", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await largeLibrary(t, bucket);
    const upload = heldOnce(bucket, "JOIN");

    vi.spyOn(console, "error").mockImplementation(() => {});
    await tickAfter(instance, 0);
    await upload.reached;

    const { id, copyUrl } = await firstRun(instance);

    assert.ok(copyUrl !== null);
    instance.database.exec(
      "update exports set state = 'failed', failure = 'gave-up', finished_at = ?1, updated_at = ?1 where id = ?2",
      Date.now(),
      id,
    );

    const path = new URL(copyUrl).pathname;

    bucket.objects.set(path, new Uint8Array(1));
    bucket.instead = failing("ABORT", refusal(403));
    await tickAfter(instance, HOUR_MS);
    await tickAfter(instance, 2 * DAY_MS);
    assert.equal(bucket.objects.has(path), false);
    assert.equal(bucket.uploads.size, 1);
    bucket.instead = () => null;
    await tickAfter(instance, HOUR_MS);
    assert.equal(bucket.uploads.size, 0);
    upload.release();
  });

  it("goes on for longer than a day while parts arrive, and ends after a day without one", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await largeLibrary(t, bucket);
    const upload = heldOnce(bucket, "PART 1");

    vi.spyOn(console, "error").mockImplementation(() => {});
    await tickAfter(instance, 0);
    await upload.reached;
    instance.database.exec("update exports set finished_at = finished_at - ?", 2 * DAY_MS);
    instance.database.exec("delete from scheduled_runs");
    await instance.tick();
    assert.deepEqual(copiesIn(instance), ["ready open"]);
    instance.database.exec("update exports set updated_at = updated_at - ?", 2 * DAY_MS);
    instance.database.exec("delete from scheduled_runs");
    await instance.tick();
    assert.equal(copiesIn(instance)[0], "failed open gave-up");
    upload.release();
  });

  it("is left alone after a change of the bucket, and aborted with the new key once the old bucket is set again", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await largeLibrary(t, bucket);
    const { config } = instance.core;
    const { dailyCopy } = config;
    const held = heldOnce(bucket, "PART 1");

    assert.ok(dailyCopy.kind === "bucket");
    await tickAfter(instance, 0);
    await held.reached;
    Object.assign(config, { dailyCopy: { ...dailyCopy, place: `${bucket.url}/other/` } });
    held.release();
    assert.equal(await untilCopyEnds(instance), "failed open replaced");

    const aborts = sent(bucket, "ABORT");

    Object.assign(config, { dailyCopy: { kind: "none", missing: [] } });
    await tickAfter(instance, 2 * DAY_MS);
    assert.deepEqual([bucket.uploads.size, sent(bucket, "ABORT")], [1, aborts]);
    Object.assign(config, { dailyCopy: { ...dailyCopy, secretAccessKey: "new-secret" } });
    instance.database.exec("delete from items");
    await tickAfter(instance, HOUR_MS);
    assert.equal(bucket.uploads.size, 0);
  });

  it("goes up in one request when the build before began its zip", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await largeLibrary(t, bucket);

    instance.database.script(
      `create trigger of_the_build_before after update of parts on exports when new.parts = 1 begin
        update exports set tally = json_remove(tally, '$.pieces') where id = new.id; end`,
    );
    await copiedAfter(instance);
    assert.deepEqual(copiesIn(instance), [GOOD]);
    assert.deepEqual(calls(bucket), ["HEAD", "PUT", "HEAD"]);
  });
});

it("sends a small daily copy with the same three requests as before, and asks for nothing later", async (t) => {
  const bucket = await fakeBucket(t);
  const instance = await libraryCopyingTo(t, bucket);

  await copiedAfter(instance);
  assert.deepEqual(calls(bucket), ["HEAD", "PUT", "HEAD"]);
  await tickAfter(instance, HOUR_MS);
  assert.deepEqual(
    calls(bucket)
      .slice(3)
      .filter((call) => call !== "HEAD"),
    [],
  );
});

const named = (key: string, offset: number, length: number) =>
  Array.from({ length }, (_, at) => `${key}:${String(offset + at)}`);

it("splits a zip into ranges that join to the same bytes at every part size", () => {
  const objects = [
    { key: "part-1", bytes: 5 },
    { key: "part-2", bytes: 0 },
    { key: "part-3", bytes: 7 },
    { key: "dir-1", bytes: 2 },
    { key: "dir-2", bytes: 1 },
    { key: "tail", bytes: 3 },
  ];
  const size = objects.reduce((sum, { bytes }) => sum + bytes, 0);
  const whole = objects.flatMap(({ key, bytes }) => named(key, 0, bytes));

  for (let length = 1; length <= size + 1; length += 1) {
    const parts = Array.from({ length: Math.ceil(size / length) }, (_, at) =>
      rangesOf(objects, { offset: at * length, length: Math.min(length, size - at * length) }),
    );

    assert.deepEqual(
      parts
        .flat()
        .flatMap(({ key, range }) =>
          range === undefined ? [] : named(key, range.offset, range.length),
        ),
      whole,
    );
  }
});
