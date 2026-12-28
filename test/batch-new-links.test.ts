import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { BatchBudgetRefusalSchema, BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const MANY = 60;

const RowSchema = z.object({ url: z.string(), itemId: z.number(), jobId: z.number() });

const pageOf = (at: number): string => `https://new.invalid/${String(at)}`;

const LINKS = Array.from({ length: MANY }, (_, at) => pageOf(at));

const HELD = LINKS.filter((_, at) => at % 2 === 0);

const TOKEN_BUDGET = 30;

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

    assert.equal(answer.status, 200, answer.body);

    return BatchResponseSchema.parse(JSON.parse(answer.body)).results.map((result) =>
      "item" in result ? [result.outcome, result.item.normalizedUrl, result.item.id] : result,
    );
  };

  const outcomes = async () =>
    (await saved()).map((result) => (Array.isArray(result) ? result.slice(0, 2) : result));

  const hold = async () => {
    const answer = await instance.send("POST", "/api/items/batch", {
      links: HELD.map((url) => ({ url })),
    });

    assert.equal(answer.status, 200, answer.body);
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

    const made = batches.mock.calls.length;

    assert.ok(made > 0 && made < MANY / 5, `${String(made)} batches`);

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

    assert.ok(times > 0 && times < MANY / 5, `${String(times)} times`);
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

  it("and those between known and repeated ones as well, each answered in its place", async () => {
    await hold();

    const batches = vi.spyOn(instance.core.db, "batch");
    const [first = "", second = "", third = "", ...rest] = LINKS;
    const sent = [first, second, second, first, third, second, ...rest];
    const answer = await instance.send("POST", "/api/items/batch", {
      links: sent.map((url) => ({ url })),
    });

    assert.equal(answer.status, 200, answer.body);

    const { results } = BatchResponseSchema.parse(JSON.parse(answer.body));
    const idOf = new Map(stored().map(({ url, itemId }) => [url, itemId]));

    const made = batches.mock.calls.length;

    assert.ok(made > 0 && made < MANY / 5, `${String(made)} batches`);
    assert.deepEqual(
      results.map((result) =>
        "item" in result ? [result.outcome, result.item.normalizedUrl, result.item.id] : result,
      ),
      sent.map((url, at) => [
        HELD.includes(url) || sent.indexOf(url) < at ? "known" : "added",
        url,
        idOf.get(url),
      ]),
    );
    assert.equal(await instance.itemTotal(), MANY);
  });

  it("and adds a known one again that another request deleted in the meantime", async () => {
    await hold();

    const { db } = instance.core;
    const batch = db.batch.bind(db);
    const gone = pageOf(10);

    vi.spyOn(db, "batch").mockImplementationOnce((writes) => {
      instance.database.exec("delete from items where normalized_url = ?", gone);

      return batch(writes);
    });

    assert.deepEqual(
      await outcomes(),
      LINKS.map((url) => [url !== gone && HELD.includes(url) ? "known" : "added", url]),
    );
    assert.equal(await instance.itemTotal(), MANY);
  });

  it("and stops at the first new one over a budget lowered on the way, with the known ones before it answered", async () => {
    await hold();

    const token = await makeToken(instance, TOKEN_BUDGET);
    const lowered = 3;

    instance.database.exec(
      `create trigger budget_lowered after insert on items when new.added_by_token = ${String(token.id)}
       begin update agent_tokens set daily_budget = ${String(lowered)} where id = new.added_by_token; end`,
    );

    const cut = await instance.sendWithToken(token.value, "POST", "/api/items/batch", {
      links: LINKS.map((url) => ({ url })),
    });

    assert.equal(cut.status, 429, cut.body);
    assert.deepEqual(
      BatchBudgetRefusalSchema.parse(JSON.parse(cut.body)).results?.map((result) =>
        "item" in result ? [result.outcome, result.item.normalizedUrl] : result,
      ),
      LINKS.slice(0, 2 * lowered + 1).map((url) => [HELD.includes(url) ? "known" : "added", url]),
    );
    assert.equal(await instance.itemTotal(), HELD.length + lowered);
  });
});
