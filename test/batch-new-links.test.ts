import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { DAY_MS } from "../src/core/contract/time-units.ts";
import { createAgentToken } from "./agent-token.ts";
import type { AgentToken } from "./agent-token.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";
import { openWeb } from "./outside-server.ts";
import { lowerBudgetOnAdd } from "./token-budget-fixtures.ts";

const MANY = 60;

const RowSchema = z.object({ url: z.string(), itemId: z.number(), jobId: z.number() });

const pageOf = (at: number): string => `https://new.invalid/${String(at)}`;

const LINKS = Array.from({ length: MANY }, (_, at) => pageOf(at));

const HELD = LINKS.filter((_, at) => at % 2 === 0);

const TOKEN_BUDGET = 30;

describe("a batch saves its new links together", () => {
  let instance: Instance;
  let web: Awaited<ReturnType<typeof openWeb>>;

  beforeEach(async () => {
    web = await openWeb("new.invalid");
    instance = await Instance.start({ network: web.network });
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    await web.stop();
  });

  const batch = async (links: ReadonlyArray<string>) => {
    const answer = await instance.send("POST", "/api/v1/items/batch", {
      links: links.map((url) => ({ url })),
    });

    assert.equal(answer.status, 200, answer.body);

    return outcomesOf(answer);
  };

  const batchOf = (token: AgentToken) =>
    instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
      links: LINKS.map((url) => ({ url })),
    });

  const hold = () => batch(HELD);

  const stored = () =>
    instance.database.rows(
      RowSchema,
      "select items.normalized_url as url, items.id as itemId, jobs.id as jobId from items join jobs on jobs.item_id = items.id and jobs.kind = 'fetch' order by items.id",
    );

  it("in the order they were sent, and queues the fetch of every link", async () => {
    const enqueued = vi.spyOn(instance.core.jobs, "enqueue");
    const answered = await batch(LINKS);

    const rows = stored();
    const queued = new Set(enqueued.mock.calls.flatMap(([ids]) => ids));

    assert.deepEqual(
      answered,
      LINKS.map(() => "added"),
    );
    assert.deepEqual(
      rows.map(({ url }) => url),
      LINKS,
    );
    assert.ok(rows.every(({ jobId }) => queued.has(jobId)));
  });

  it("at one time for each group, so that its budget is counted on the day of its Items", async () => {
    let now = Date.now();

    await atClock(
      () => (now += 1),
      () => batch(LINKS),
    );

    const times = instance.database.count("select count(distinct saved_at) as n from items");

    assert.ok(times > 0 && times < MANY / 5, `${String(times)} times`);
  });

  it("and counts a budget lowered on the way on the day that its Items are saved", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: MANY });
    const lowered = 3;
    let now = Date.now();

    lowerBudgetOnAdd(instance, token, lowered);

    const saved = await atClock(
      () => (now += DAY_MS),
      () => batchOf(token),
    );
    const most = instance.database.count(
      "select count(*) as n from items group by saved_at / cast(? as integer) order by n desc limit 1",
      DAY_MS,
    );

    assert.equal(saved.status, 200, saved.body);
    assert.equal(await instance.itemTotal(), MANY);
    assert.ok(most > 0 && most <= lowered, `${String(most)} Items on one day`);
  });

  it("and answers known for the one that another request saved in the meantime", async () => {
    const { db } = instance.core;
    const written = db.batch.bind(db);
    const late = pageOf(30);

    vi.spyOn(db, "batch").mockImplementationOnce(async (writes) => {
      const results = await written(writes);

      instance.database.exec(
        "insert into items (source, kind, normalized_url, original_url, saved_at) values ('other', 'link', ?, ?, 1)",
        late,
        late,
      );

      return results;
    });

    assert.deepEqual(
      await batch(LINKS),
      LINKS.map((url) => (url === late ? "known" : "added")),
    );
    assert.equal(await instance.itemTotal(), MANY);
    assert.equal(stored().length, MANY - 1);
  });

  it("and those between known and repeated ones as well, each answered in its place", async () => {
    await hold();

    const batches = vi.spyOn(instance.core.db, "batch");
    const [first = "", second = "", third = "", ...rest] = LINKS;
    const sent = [first, second, second, first, third, second, ...rest];
    const answered = await batch(sent);

    const made = batches.mock.calls.length;

    assert.ok(made > 0 && made < MANY / 5, `${String(made)} batches`);
    assert.deepEqual(
      answered,
      sent.map((url, at) => (HELD.includes(url) || sent.indexOf(url) < at ? "known" : "added")),
    );
    assert.deepEqual(
      storedItems(instance).map(({ url }) => url),
      [...HELD, ...LINKS.filter((url) => !HELD.includes(url))],
    );
    assert.equal(await instance.itemTotal(), MANY);
  });

  it("and refuses a known one that another request deleted in the meantime", async () => {
    await hold();

    const { db } = instance.core;
    const written = db.batch.bind(db);
    const gone = pageOf(10);

    vi.spyOn(db, "batch").mockImplementationOnce(async (writes) => {
      const results = await written(writes);

      instance.database.exec("delete from items where normalized_url = ?", gone);

      return results;
    });

    assert.deepEqual(
      await batch(LINKS),
      LINKS.map((url) => {
        if (url === gone) return "refused";

        return HELD.includes(url) ? "known" : "added";
      }),
    );
    assert.equal(await instance.itemTotal(), MANY - 1);
  });

  it("and stops at the first new one over a budget lowered on the way, with those before it saved", async () => {
    await hold();

    const token = await createAgentToken(instance, "budget agent", { dailyBudget: TOKEN_BUDGET });
    const lowered = 3;

    lowerBudgetOnAdd(instance, token, lowered);

    const cut = await batchOf(token);

    assert.equal(cut.status, 429, cut.body);
    assert.deepEqual(
      storedItems(instance).map(({ url }) => url),
      [...HELD, ...LINKS.filter((url) => !HELD.includes(url)).slice(0, lowered)],
    );
  });
});
