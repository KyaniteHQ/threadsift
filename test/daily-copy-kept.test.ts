import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";
import { z } from "zod";

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import {
  copiedAfter,
  copiedAtOnce,
  copiesIn,
  copyStatus,
  itemsKept,
  fakeBucket,
  libraryCopyingTo,
  tickAfter,
  untilCopyEnds,
} from "./copy-bucket-fixtures.ts";
import type { FakeBucket } from "./copy-bucket-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder, paste } from "./library-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, withManifest, zipOf } from "./zip-fixtures.ts";

const GOOD = "removing good";

const WAITING_LINK =
  "insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at) values ('https://w.test/', 'https://w.test/', 'no-host', 1, 1)";

const FinishedSchema = z.object({ finished_at: z.number() });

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
    await itemsKept(instance, 0);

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

  it("of a build that also copied the empty library stay for 30 days and until newer ones exist, whatever it marked or counted", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket, 4);

    await dailyCopies(instance, 6);
    await copiedAtOnce(instance, 3);
    instance.database.script(`
      update exports set tally = json_remove(tally, '$.held');
      update exports set tally = json_set(tally, '$.tables.items.rows', 0) where id > 6;
      update exports set copy_state = 'removing' where id <= 2;
    `);
    await itemsKept(instance, 0);

    const before = pathsIn(bucket);
    const left = () => pathsIn(bucket).filter((path) => before.includes(path));

    assert.equal(before.length, 9);
    await tickAfter(instance, HOUR_MS);
    assert.deepEqual(pathsIn(bucket), before);
    assert.equal(bucket.requests.at(-1), `HEAD ${String(before[5])}`);

    const status = await copyStatus(instance);

    assert.ok(status.state === "set-up");
    assert.deepEqual(
      instance.database.rows(FinishedSchema, "select finished_at from exports where id = 6"),
      [{ finished_at: status.lastGood?.at }],
    );

    await paste(instance, "after", { title: "After" });
    await copiedAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.size, 10);
    await copiedAtOnce(instance, 7);
    await dailyCopies(instance, 20);
    assert.deepEqual(left(), before);
    assert.partialDeepStrictEqual(await copyStatus(instance), { undeleted: false });
    await dailyCopies(instance, 12);
    assert.deepEqual(left(), []);
  });

  it.for([
    { sizes: [4, 2, 1], stays: [4] },
    { sizes: [2, 4, 1], stays: [4] },
    { sizes: [2, 1], stays: [2] },
    { sizes: [3, 2], stays: [] },
  ])(
    "after losses through $sizes Items: of those older than a week only $stays stays, and not for good",
    async ({ sizes, stays }, t) => {
      const bucket = await fakeBucket(t);
      const instance = await libraryCopyingTo(t, bucket, sizes[0]);
      const sizeAt = new Map<string, number>();

      await inOrder(sizes, async (size) => {
        await itemsKept(instance, size);
        await copiedAfter(instance, DAY_MS);
        sizeAt.set(pathsIn(bucket).at(-1) ?? "", size);
      });

      const old = () =>
        pathsIn(bucket)
          .slice(0, -8)
          .map((path) => sizeAt.get(path));

      await dailyCopies(instance, 12);
      assert.deepEqual(old(), stays);
      await dailyCopies(instance, 20);
      assert.deepEqual(old(), []);
    },
  );

  it("of an earlier build take no place of the fullest one that was counted when it was finished", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket, 4);

    await copiedAfter(instance, DAY_MS);
    instance.database.exec(
      "update exports set tally = json_set(json_remove(tally, '$.held'), '$.tables.items.rows', 100)",
    );
    await copiedAfter(instance, DAY_MS);

    const both = pathsIn(bucket);

    await itemsKept(instance, 1);
    await dailyCopies(instance, 12);
    assert.deepEqual(pathsIn(bucket).slice(0, 2), both);
  });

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
      emptying ??= itemsKept(instance, 0);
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
      await itemsKept(instance, 0);

      return new Response(null, { status: 500 });
    };
    await tickAfter(instance, 0);
    assert.equal(await untilCopyEnds(instance), GOOD);
    assert.equal(bucket.objects.size, 1);
  });
});
