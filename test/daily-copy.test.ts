import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { COPY_SETTINGS } from "../src/core/contract/daily-copy-contract.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { runDailyCopy } from "../src/features/backup/core/daily-copy.ts";
import { copyDestinationOf } from "../src/targets/shared/copy-destination.ts";
import { dailyCopyProblems } from "../web/src/settings/daily-copy-text.ts";
import {
  copiedAfter,
  copiedAtOnce,
  copiesIn,
  fakeBucket,
  copyStatus,
  instanceCopyingTo,
  libraryCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import type { FakeBucket } from "./copy-bucket-fixtures.ts";
import { firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { bytesOfKey, postTextKey } from "./file-store-fixtures.ts";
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
    const bucket = await fakeBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const library = await savedLibrary(instance, { inlineText: 2, fileText: 1 });

    assert.deepEqual(await copyStatus(instance), {
      state: "set-up",
      lastGood: null,
      problem: null,
      incompleteItems: [],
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
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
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
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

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

  it("keeps the good copy of an earlier bucket, however many copies the next bucket gets", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
    const { dailyCopy } = instance.core.config;

    assert.ok(dailyCopy.kind === "bucket");
    await copiedAfter(instance);

    const [earlier] = bucket.objects.keys();
    const next = { ...dailyCopy, place: `${bucket.url}/other/` };

    Object.assign(instance.core.config, { dailyCopy: next });

    for (let day = 0; day < 8; day += 1) {
      await copiedAfter(instance, DAY_MS);
    }

    assert.equal(bucket.objects.size, 9);
    Object.assign(instance.core.config, { dailyCopy });
    await tickAfter(instance, HOUR_MS);
    assert.equal(bucket.objects.has(String(earlier)), true);
  });

  it.for([
    [
      "the bucket refuses the key",
      () => () => new Response(null, { status: 403 }),
      "copy-refused",
      "refused",
      [],
    ],
    [
      "the upload breaks",
      () => (method: string) => (method === "PUT" ? new Response(null, { status: 500 }) : null),
      "gave-up",
      "failed",
      [1, 2, 3, 1, 2, 3],
    ],
    [
      "the bucket stored less than it was sent",
      ({ objects }: FakeBucket) =>
        (method: string, path: string, body: Uint8Array) => {
          if (method !== "PUT") return null;

          objects.set(path, body.subarray(1));

          return new Response(null);
        },
      "gave-up",
      "failed",
      [1, 2, 3, 1, 2, 3],
    ],
  ] as const)(
    "counts no copy as good when %s, tries again after an hour and says so",
    async ([, instead, failure, problem, tries], t) => {
      const bucket = await fakeBucket(t);
      const instance = await libraryCopyingTo(t, bucket);
      const attempts = loggedAttempts("export");

      bucket.instead = instead(bucket);
      await tickAfter(instance, 0);
      assert.equal(await untilCopyEnds(instance), `failed open ${failure}`);
      assert.deepEqual(attempts(), tries);
      assert.deepEqual(await copyStatus(instance), {
        state: "set-up",
        lastGood: null,
        problem,
        incompleteItems: [],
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

  it("sends no copy that lacks a file of the library, names the Item, and copies again once the file is back", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await instanceCopyingTo(t, bucket);
    const { id } = firstLongText(await savedLibrary(instance, { inlineText: 1, fileText: 2 }));
    const text = await bytesOfKey(instance, postTextKey(id));

    await instance.core.files.delete([postTextKey(id)]);
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open copy-not-restorable");
    assert.deepEqual(bucket.requests, []);

    const status = await copyStatus(instance);

    assert.partialDeepStrictEqual(status, {
      lastGood: null,
      problem: "incomplete",
      incompleteItems: [{ id, title: "Title of item-1" }],
    });
    assert.match(dailyCopyProblems(status).join(" "), /Paste the link of “Title of item-1” again/u);

    await instance.core.files.put(postTextKey(id), text);
    await copiedAfter(instance, HOUR_MS);
    assert.equal(copiesIn(instance).at(-1), GOOD);
    assert.partialDeepStrictEqual(await copyStatus(instance), {
      problem: null,
      incompleteItems: [],
    });
  });

  it("sends no export that a Restore would refuse", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    instance.database.script(
      `create trigger refused after update of state on exports when new.state = 'ready' begin
        update exports set tally = json_set(tally, '$.refused.count', 1) where id = new.id; end`,
    );
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open copy-not-restorable");
    assert.deepEqual(bucket.requests, []);
  });

  it("keeps a good copy when the bucket answers that it is there without its size", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);
    bucket.instead = () => new Response(null);
    await tickAfter(instance, HOUR_MS);
    assert.deepEqual(copiesIn(instance), ["expired good"]);
  });

  it("says that no copy was stored for days, and nothing of old copies, when the key is wrong", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    bucket.instead = () => new Response(null, { status: 403 });
    await copiedAfter(instance);
    await copiedAfter(instance, HOUR_MS);
    await copiedAfter(instance, 2 * DAY_MS + HOUR_MS);
    assert.deepEqual(await copyStatus(instance), {
      state: "set-up",
      lastGood: null,
      problem: "refused",
      incompleteItems: [],
      overdue: true,
      undeleted: false,
    });
  });

  it.for([403, 404])(
    "goes on deleting the other old copies when one deletion is answered with %i, and says so after 2 days",
    async (refusal, t) => {
      const bucket = await fakeBucket(t);
      const instance = await libraryCopyingTo(t, bucket);
      const undeleted = async () => {
        const status = await copyStatus(instance);

        return status.state === "set-up" && [status.undeleted, status.overdue];
      };

      await copiedAtOnce(instance, 10);

      const [stuck] = bucket.objects.keys();

      instance.database.exec(
        `update exports set copy_state = 'removing', created_at = created_at - ${String(8 * DAY_MS)} where id <= 3`,
      );
      bucket.instead = (method, path) =>
        method === "DELETE" && path === stuck ? new Response(null, { status: refusal }) : null;
      await tickAfter(instance, MINUTE_MS);
      assert.equal(bucket.objects.has(String(stuck)), true);
      assert.equal(copiesIn(instance).filter((copy) => copy.endsWith("removed")).length, 2);
      await copiedAfter(instance, HOUR_MS);
      assert.deepEqual(await undeleted(), [false, false]);
      bucket.instead = () => new Response(null, { status: 500 });
      await tickAfter(instance, 2 * DAY_MS);
      assert.deepEqual(await undeleted(), [true, true]);
    },
  );

  it("deletes a replaced copy before the leftovers of a long outage", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAtOnce(instance, 8);

    const [replaced] = bucket.objects.keys();

    instance.database.script(`
      update exports set copy_state = 'removing', created_at = created_at - ${String(8 * DAY_MS)} where id = 1;
      with recursive leftover (n) as (select 1 union all select n + 1 from leftover where n < 200)
        insert into exports (state, created_at, finished_at, updated_at, tally, changes_from, failure, copy_url, copy_layout, copy_state)
        select 'expired', created_at, finished_at, updated_at, tally, 0, 'gave-up', copy_url || n, copy_layout, 'open' from exports, leftover where id = 1;
    `);
    await tickAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.has(String(replaced)), false);
    assert.equal(bucket.objects.size, 7);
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
      "an endpoint with a path, which could hold another bucket's address",
      { ...FULL_SETTINGS, THREADSIFT_BACKUP_ENDPOINT: "https://s3.invalid/team" },
      ["THREADSIFT_BACKUP_ENDPOINT"],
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
