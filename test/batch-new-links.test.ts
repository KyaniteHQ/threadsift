import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";

const MANY = 60;

const RowSchema = z.object({ url: z.string(), itemId: z.number(), jobId: z.number() });

const pageOf = (at: number): string => `https://new.invalid/${String(at)}`;

const LINKS = Array.from({ length: MANY }, (_, at) => pageOf(at));

describe("a batch saves its new links together", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const saved = async () => {
    const answer = await instance.send("POST", "/api/items/batch", {
      links: LINKS.map((url) => ({ url })),
    });

    return BatchResponseSchema.parse(JSON.parse(answer.body)).results.map((result) =>
      "item" in result ? [result.outcome, result.item.normalizedUrl, result.item.id] : result,
    );
  };

  const stored = () =>
    instance.database.rows(
      RowSchema,
      "select items.normalized_url as url, items.id as itemId, jobs.id as jobId from items join jobs on jobs.item_id = items.id and jobs.kind = 'fetch' order by items.id",
    );

  it("with few database calls, and queues the fetch of every link", async () => {
    const batches = vi.spyOn(instance.core.db, "batch");
    const enqueued = vi.spyOn(instance.core.jobs, "enqueue");
    const answered = await saved();

    assert.ok(batches.mock.calls.length < MANY / 5, `${String(batches.mock.calls.length)} batches`);

    const rows = stored();
    const queued = new Set(enqueued.mock.calls.flatMap(([ids]) => ids));

    assert.deepEqual(
      answered,
      rows.map(({ url, itemId }) => ["added", url, itemId]),
    );
    assert.deepEqual(
      rows.map(({ url }) => url),
      LINKS,
    );
    assert.ok(rows.every(({ jobId }) => queued.has(jobId)));
  });

  it("at one time for each group, so that its budget is counted on the day of its Items", async () => {
    let now = Date.now();

    await atClock(() => (now += 1), saved);

    const times = instance.database.count("select count(distinct saved_at) as n from items");

    assert.ok(times < MANY / 5, `${String(times)} times`);
  });

  it("and answers known for the one that another request saved in the meantime", async () => {
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    const late = pageOf(30);

    vi.spyOn(db, "batch").mockImplementationOnce((writes) => {
      instance.database.exec(
        "insert into items (source, kind, normalized_url, original_url, saved_at) values ('other', 'link', ?, ?, 1)",
        late,
        late,
      );

      return batch(writes);
    });

    const answered = await saved();

    assert.deepEqual(
      answered.map((result) => (Array.isArray(result) ? result.slice(0, 2) : result)),
      LINKS.map((url) => [url === late ? "known" : "added", url]),
    );
    assert.equal(await instance.itemTotal(), MANY);
    assert.equal(stored().length, MANY - 1);
  });
});
