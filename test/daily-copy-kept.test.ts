import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import {
  copiedAfter,
  copiedAtOnce,
  copiesIn,
  copyStatus,
  emptiedTo,
  fakeBucket,
  libraryCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import type { FakeBucket } from "./copy-bucket-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, withManifest, zipOf } from "./zip-fixtures.ts";

const GOOD = "removing good";

const WAITING_LINK =
  "insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at) values ('https://w.test/', 'https://w.test/', 'no-host', 1, 1)";

const pathsIn = ({ objects }: FakeBucket) => [...objects.keys()];

async function dailyCopies(instance: Instance, days: number): Promise<void> {
  for (let day = 0; day < days; day += 1) {
    await copiedAfter(instance, DAY_MS);
  }
}

describe("the copies in the bucket", () => {
  it("stay when the library was emptied, through refused Restores and the days after, until newer copies of a library with Items replace them", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await dailyCopies(instance, 7);

    const real = pathsIn(bucket);
    const [zip = new Uint8Array(0)] = bucket.objects.values();
    const older = zipOf(
      withManifest(await entriesOf(zip), (manifest) => ({
        ...manifest,
        migration: "0009_older.sql",
      })),
    );

    assert.equal(real.length, 7);
    await emptiedTo(instance, 0);

    for (let attempt = 0; attempt < 7; attempt += 1) {
      await startedRestore(instance, older);
      await settledRestore(instance, ["failed"]);
      await copiedAfter(instance, MINUTE_MS);
    }

    await dailyCopies(instance, 10);
    assert.deepEqual(pathsIn(bucket), real);
    assert.equal(copiesIn(instance).length, 7);

    const status = await copyStatus(instance);

    assert.partialDeepStrictEqual(status, { problem: null, overdue: false, undeleted: false });
    assert.ok(status.state === "set-up" && status.lastGood !== null);

    await paste(instance, "after", { title: "After" });
    await copiedAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.size, 8);
    await dailyCopies(instance, 5);
    assert.deepEqual(
      pathsIn(bucket).filter((path) => real.includes(path)),
      real.slice(5),
    );
    await dailyCopies(instance, 2);
    assert.equal(pathsIn(bucket).filter((path) => real.includes(path)).length, 0);
  });

  it("of a build that also copied the empty library stay until a week of new copies exists, and an empty one holds no new copy back", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await dailyCopies(instance, 6);
    instance.database.script(`
      update exports set tally = json_remove(tally, '$.held');
      update exports set tally = json_set(tally, '$.tables.items.rows', 0) where id = 6;
      update exports set copy_state = 'removing' where id <= 3;
    `);
    await emptiedTo(instance, 0);

    const before = pathsIn(bucket);
    const sizeOf = (at: number) => bucket.objects.get(before[at] ?? "")?.length;

    await tickAfter(instance, HOUR_MS);
    assert.deepEqual(pathsIn(bucket), before);
    assert.equal(bucket.requests.at(-1), `HEAD ${String(before[4])}`);

    const status = await copyStatus(instance);

    assert.ok(status.state === "set-up");
    assert.equal(status.lastGood?.bytes, sizeOf(4));
    await tickAfter(instance, 3 * DAY_MS);
    assert.partialDeepStrictEqual(await copyStatus(instance), { undeleted: false });

    instance.database.exec("update exports set created_at = ? where id = 6", Date.now());
    await paste(instance, "after", { title: "After" });
    await copiedAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.size, 7);
    await dailyCopies(instance, 5);
    assert.deepEqual(pathsIn(bucket).slice(0, 6), before);
    await dailyCopies(instance, 8);
    assert.equal(pathsIn(bucket).filter((path) => before.includes(path)).length, 0);
  });

  it.for([
    [4, 1, true],
    [2, 1, true],
    [3, 2, false],
  ] as const)(
    "after a loss from %i to %i Items: the fullest one stays longer than a week: %s, but not for good",
    async ([from, to, stays], t) => {
      const bucket = await fakeBucket(t);
      const instance = await libraryCopyingTo(t, bucket, from);

      await copiedAfter(instance);

      const [fullest = ""] = pathsIn(bucket);

      await emptiedTo(instance, to);
      await dailyCopies(instance, 12);
      assert.equal(bucket.objects.has(fullest), stays);
      assert.equal(bucket.objects.size, stays ? 9 : 8);
      await dailyCopies(instance, 20);
      assert.equal(bucket.objects.has(fullest), false);
    },
  );

  it("younger than a week stay, however many newer ones there are, and older ones go without a new copy", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAtOnce(instance, 10);

    const before = pathsIn(bucket);

    await copiedAfter(instance, 6 * DAY_MS);
    assert.deepEqual(pathsIn(bucket).slice(0, 10), before);
    bucket.instead = (method) => (method === "PUT" ? new Response(null, { status: 403 }) : null);
    await copiedAfter(instance, DAY_MS);
    assert.deepEqual(
      pathsIn(bucket).filter((path) => before.includes(path)),
      before.slice(4),
    );
  });
});

describe("what a zip holds is settled when it is finished", () => {
  it("so one of a library emptied meanwhile is not sent, also when a Waiting link came after it, and that link alone is copied next", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);
    const { files } = instance.core;
    const put = files.put.bind(files);
    let emptying: Promise<void> | null = null;

    const spied = vi.spyOn(files, "put").mockImplementation(async (key, bytes) => {
      emptying ??= emptiedTo(instance, 0);
      await emptying;
      await put(key, bytes);
    });

    instance.database.script(
      `create trigger refilled after update of state on exports when new.state = 'ready' begin ${WAITING_LINK}; end`,
    );
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), "failed open replaced");
    assert.deepEqual(bucket.requests, []);
    spied.mockRestore();
    instance.database.exec("drop trigger refilled");
    await copiedAfter(instance, MINUTE_MS);
    assert.deepEqual(copiesIn(instance), ["failed open replaced", GOOD]);
  });

  it("so a full one is still sent when the library was emptied before its upload", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    vi.spyOn(console, "error").mockImplementation(() => {});
    bucket.instead = async (method) => {
      if (method !== "PUT") return null;

      bucket.instead = () => null;
      await emptiedTo(instance, 0);

      return new Response(null, { status: 500 });
    };
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), GOOD);
    assert.equal(bucket.objects.size, 1);
  });
});
