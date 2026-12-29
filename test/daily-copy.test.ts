import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { COPY_SETTINGS } from "../src/core/contract/daily-copy-contract.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { runDailyCopy } from "../src/features/backup/core/daily-copy.ts";
import { copyDestinationOf } from "../src/targets/shared/copy-destination.ts";
import {
  copiedAfter,
  copiesIn,
  copyBucket,
  copyStatus,
  instanceCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import { savedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { loggedAttempts } from "./job-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const GOOD = "removing good";

const FULL_SETTINGS = {
  THREADSIFT_BACKUP_ENDPOINT: "https://s3.invalid",
  THREADSIFT_BACKUP_BUCKET: "copies",
  THREADSIFT_BACKUP_ACCESS_KEY_ID: "id",
  THREADSIFT_BACKUP_SECRET_ACCESS_KEY: "secret",
};

describe("the daily copy", () => {
  it("puts the whole library in the bucket, says so, and a Restore of the stored file brings it back", async (t) => {
    const bucket = await copyBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const library = await savedLibrary(instance, { inlineText: 2, fileText: 1 });

    assert.deepEqual(await copyStatus(instance), {
      state: "set-up",
      lastGood: null,
      problem: null,
      overdue: false,
      undeleted: false,
    });
    await copiedAfter(instance);

    const [[path, zip] = ["", new Uint8Array(0)], ...others] = bucket.objects;
    const status = await copyStatus(instance);

    assert.deepEqual(others, []);
    assert.match(path, /^\/copies\/threadsift-\d{4}-\d{2}-\d{2}-[\w-]{16}\.zip$/u);
    assert.deepEqual(bucket.unsigned, []);
    assert.ok(status.state === "set-up" && status.lastGood !== null);
    assert.equal(status.lastGood.bytes, zip.length);

    const into = await Instance.start({ secretKey: SECRET_KEY });

    t.onTestFinished(() => into.close());
    await into.setUp();
    await startedRestore(into, zip);

    const { restored } = await restoredDone(into);

    assert.equal(restored["items"], library.ids.length);
    assert.equal(restored["highlights"], 1);
    assert.equal((await into.detail(library.highlightedId)).highlights.items.length, 1);
  });

  it("starts the next copy after a day, after an update of the database or for a new bucket, and also when the clock was set back", async (t) => {
    const bucket = await copyBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const { core, database } = instance;
    const count = () => copiesIn(instance).length;

    await copiedAfter(instance);
    await copiedAfter(instance, DAY_MS - HOUR_MS);
    assert.equal(count(), 1);
    await copiedAfter(instance, HOUR_MS);
    assert.equal(count(), 2);

    database.exec("update exports set copy_layout = 'of the build before'");
    await copiedAfter(instance, MINUTE_MS);
    assert.equal(count(), 3);

    await tickAfter(instance, -2 * DAY_MS);
    database.exec("delete from scheduled_runs");
    await copiedAfter(instance);
    assert.equal(count(), 4);

    const { dailyCopy } = core.config;

    assert.ok(dailyCopy.kind === "bucket");

    const inBucket = (changed: Readonly<Partial<typeof dailyCopy>>) =>
      runDailyCopy(
        { ...core, config: { ...core.config, dailyCopy: { ...dailyCopy, ...changed } } },
        Date.now(),
      );

    await inBucket({ secretAccessKey: "new-secret" });
    assert.equal(count(), 4);
    await inBucket({ place: `${bucket.url}/other/` });
    assert.equal(count(), 5);
    assert.deepEqual(await untilCopyEnds(instance), "failed open replaced");
    assert.deepEqual(
      bucket.requests.filter((line) => line.startsWith("DELETE") || line.includes("/other/")),
      [],
    );
  });

  it("keeps the last 7 good copies, and a copy that fails removes none", async (t) => {
    const bucket = await copyBucket(t);
    const instance = await instanceCopyingTo(t, bucket);

    for (let day = 0; day < 8; day += 1) {
      await copiedAfter(instance, DAY_MS);
    }

    const [first] = bucket.requests;
    const paths = [...bucket.objects.keys()];

    assert.equal(paths.length, 8);
    await tickAfter(instance, HOUR_MS);
    assert.deepEqual([...bucket.objects.keys()], paths.slice(1));
    assert.equal(first, `HEAD ${String(paths[0])}`);

    bucket.instead = () => new Response(null, { status: 403 });
    await tickAfter(instance, DAY_MS);
    assert.equal(await untilCopyEnds(instance), "failed open copy-refused");
    await tickAfter(instance, HOUR_MS);
    assert.deepEqual([...bucket.objects.keys()], paths.slice(1));
    assert.equal(copiesIn(instance).filter((copy) => copy.endsWith("good")).length, 7);
  });

  it.for([
    [
      "the bucket refuses the key",
      () => new Response(null, { status: 403 }),
      "copy-refused",
      "refused",
      [],
    ],
    [
      "the upload breaks",
      (method: string) => (method === "PUT" ? new Response(null, { status: 500 }) : null),
      "gave-up",
      "failed",
      [1, 2, 3],
    ],
    [
      "the bucket stored less than it was sent",
      (method: string) => (method === "PUT" ? new Response(null) : null),
      "gave-up",
      "failed",
      [1, 2, 3],
    ],
  ] as const)(
    "counts no copy as good when %s, tries again after an hour and says so",
    async ([, instead, failure, problem, tries], t) => {
      const bucket = await copyBucket(t);
      const instance = await instanceCopyingTo(t, bucket);
      const attempts = loggedAttempts("export");

      bucket.instead = instead;
      await tickAfter(instance, 0);
      assert.equal(await untilCopyEnds(instance), `failed open ${failure}`);
      assert.deepEqual(attempts(), tries);
      assert.deepEqual(await copyStatus(instance), {
        state: "set-up",
        lastGood: null,
        problem,
        overdue: false,
        undeleted: false,
      });

      bucket.instead = () => null;
      await copiedAfter(instance, HOUR_MS - MINUTE_MS);
      assert.equal(copiesIn(instance).length, 1);
      await copiedAfter(instance, MINUTE_MS);
      assert.equal(copiesIn(instance).at(-1), GOOD);
    },
  );

  it("sends no export that a Restore would refuse", async (t) => {
    const bucket = await copyBucket(t);
    const instance = await instanceCopyingTo(t, bucket);

    instance.database.script(
      `create trigger refused after update of state on exports when new.state = 'ready' begin
        update exports set tally = json_set(tally, '$.refused.count', 1) where id = new.id; end`,
    );
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open copy-not-restorable");
    assert.deepEqual(bucket.requests, []);
  });

  it("goes on deleting the other old copies when one cannot be deleted, and says so after 2 days", async (t) => {
    const bucket = await copyBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const undeleted = async () => {
      const status = await copyStatus(instance);

      return status.state === "set-up" && [status.undeleted, status.overdue];
    };

    for (let day = 0; day < 3; day += 1) {
      await copiedAfter(instance, DAY_MS);
    }

    const [stuck] = bucket.objects.keys();

    instance.database.exec("update exports set copy_state = 'removing'");
    bucket.instead = (method, path) =>
      method === "DELETE" && path === stuck ? new Response(null, { status: 403 }) : null;
    await tickAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.has(String(stuck)), true);
    assert.equal(copiesIn(instance).filter((copy) => copy.endsWith("removed")).length, 2);
    await copiedAfter(instance, HOUR_MS);
    assert.deepEqual(await undeleted(), [false, false]);
    bucket.instead = () => new Response(null, { status: 500 });
    await tickAfter(instance, 2 * DAY_MS);
    assert.deepEqual(await undeleted(), [true, true]);
  });

  it("copies nothing and runs on when the endpoint would send the zip in clear text", async (t) => {
    const instance = await Instance.start({
      variables: { ...FULL_SETTINGS, THREADSIFT_BACKUP_ENDPOINT: "http://s3.invalid" },
    });

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await copiedAfter(instance);
    assert.deepEqual(await copyStatus(instance), {
      state: "not-set-up",
      missing: ["THREADSIFT_BACKUP_ENDPOINT"],
    });
    assert.deepEqual(copiesIn(instance), []);
  });

  it.for([
    ["nothing", {}, COPY_SETTINGS],
    [
      "no keys",
      {
        ...FULL_SETTINGS,
        THREADSIFT_BACKUP_ACCESS_KEY_ID: undefined,
        THREADSIFT_BACKUP_SECRET_ACCESS_KEY: undefined,
      },
      ["THREADSIFT_BACKUP_ACCESS_KEY_ID", "THREADSIFT_BACKUP_SECRET_ACCESS_KEY"],
    ],
    [
      "a bucket name with a path in it",
      { ...FULL_SETTINGS, THREADSIFT_BACKUP_BUCKET: "a/../b" },
      ["THREADSIFT_BACKUP_BUCKET"],
    ],
  ] as const)("names what is missing or unusable in %s", ([, variables, missing]) => {
    assert.deepEqual(copyDestinationOf(variables), { kind: "none", missing });
  });
});
