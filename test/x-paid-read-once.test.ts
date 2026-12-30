import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { DAY_MS, HOUR_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { X_API_DAY_LIMIT_MICROS } from "../src/core/contract/x-api-contract.ts";
import { itemSpentOn, utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { tickedAt, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { ROOT_ID, lookup, post, searchPage } from "./x-api-fixtures.ts";
import { X_API_DEFAULT_LIMITS } from "./x-check-fixtures.ts";

const LINK = `https://x.com/reader_one/status/${ROOT_ID}`;

const LOOKUP = `/2/tweets/${ROOT_ID}`;

const JobSchema = z.object({ state: z.string(), attempts: z.number() });

const ItemSchema = z.object({ id: z.number(), note: z.string().nullable() });

describe("a paid read of an X post whose answer was not saved", () => {
  let instance: Instance;
  let server: Awaited<ReturnType<typeof listening>>;
  let asked: Array<string> = [];
  let answers: (
    path: string,
    outgoing: Readonly<{ destroy: () => void }>,
  ) => Promise<Response> | Response;

  const fetchJob = () =>
    instance.database
      .rows(JobSchema, "select state, attempts from jobs where kind = 'fetch' order by id")
      .at(-1);

  const item = () => {
    const [row] = instance.database.rows(ItemSchema, "select id, x_note as note from items");

    assert.ok(row !== undefined);

    return row;
  };

  const readerChosen = async (reader: string) => {
    assert.equal((await instance.send("PUT", "/api/settings/x", { reader })).status, 200);
  };

  const onlyTheUnpaidIsRead = async (now: number) => {
    const unpaid = "1900000000000000300";

    instance.database.exec(
      "insert into items (source, kind, normalized_url, original_url, saved_at, fetch_result) values ('x', 'x-post', ?1, ?1, 1, 'not-requested')",
      `https://x.com/i/status/${unpaid}`,
    );
    assert.equal(
      (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
      200,
    );
    answers = (path) =>
      Response.json(
        path.startsWith("/2/tweets/search")
          ? searchPage([])
          : lookup(post({ id: unpaid, conversationId: unpaid })),
      );
    await tickedAt(instance, now);
    await tickedAt(instance, now + HOUR_MS);
    assert.equal(instance.database.rowCount("items", `post_text = 'Post ${unpaid}'`), 1);
    assert.equal(
      instance.database.rowCount(
        "scheduled_runs",
        `task = 'owed-x-release' and last_run_at = ${String(now + HOUR_MS)}`,
      ),
      1,
    );
    assert.equal(asked.filter((path) => path === LOOKUP).length, 1);
  };

  const retried = async () => {
    instance.database.exec("update jobs set next_attempt_at = 0 where state = 'queued'");
    await instance.tick();
    await until("the fetch ended", fetchJob, (job) => job?.state === "done");
  };

  const failedOnce = async () => {
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until("the first attempt failed", fetchJob, (job) => job?.attempts === 1);
  };

  beforeEach(async () => {
    asked = [];
    answers = (path) =>
      Response.json(
        path.startsWith("/2/tweets/search") ? searchPage([]) : lookup(post({ id: ROOT_ID })),
      );
    server = await listening((request, { outgoing }) => {
      const { pathname } = new URL(request.url);

      if (pathname.startsWith("/2/tweets")) asked.push(pathname);

      return answers(pathname, {
        destroy: () => {
          outgoing.destroy();
        },
      });
    });
    instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });
    await instance.setUp();
    assert.equal(
      (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
      200,
    );
    asked = [];
  });

  afterEach(async () => {
    await instance.close();
    await server.stop();
  });

  it("is not paid again by itself, and Try again reads the post", async () => {
    instance.database.exec(
      "create trigger refuse_save before update of fetched_at on items when new.fetched_at is not null begin select raise(abort, 'refused'); end",
    );
    await failedOnce();

    const paid = asked.length;
    const spent = await itemSpentOn(instance.core.db, item().id, utcDayOf(Date.now()));

    assert.ok(paid > 0 && spent > 0);
    instance.database.exec("drop trigger refuse_save");
    await retried();
    assert.equal(asked.length, paid);
    assert.equal(await itemSpentOn(instance.core.db, item().id, utcDayOf(Date.now())), spent);
    assert.equal(item().note, "api-not-repeated");

    await instance.send("POST", "/api/v1/items", { url: LINK });
    await until("the post was read", item, ({ note }) => note === null);
    assert.ok(asked.length > paid);
  });

  it("is not paid again when the UTC day changed before the retry", async () => {
    instance.database.exec(
      "create trigger refuse_save before update of fetched_at on items when new.fetched_at is not null begin select raise(abort, 'refused'); end",
    );
    await failedOnce();

    const paid = asked.length;

    instance.database.exec("drop trigger refuse_save");

    const midnight = startOfUtcDay(Date.now()) + DAY_MS;

    instance.database.exec("update x_api_item_spend set day = ?", utcDayOf(midnight - 1));
    instance.database.exec("update jobs set next_attempt_at = 0 where state = 'queued'");
    vi.spyOn(Date, "now").mockReturnValue(midnight + 60_000);

    try {
      await instance.tick();
      await until("the fetch ended", fetchJob, (job) => job?.state === "done");
    } finally {
      vi.restoreAllMocks();
    }

    assert.equal(asked.length, paid);
    assert.equal(item().note, "api-not-repeated");
  });

  it("is not paid again when the process stopped during the read and starts again two days later", async () => {
    const { promise: stopped, resolve: stop } = Promise.withResolvers<null>();

    answers = async (path) => {
      if (path === LOOKUP) await stopped;

      return Response.json(path === LOOKUP ? lookup(post({ id: ROOT_ID })) : searchPage([]));
    };
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until(
      "the post was asked for",
      () => asked.length,
      (times) => times === 1,
    );

    instance.database.exec("update jobs set claim_expires = 0 where kind = 'fetch'");

    const later = Date.now() + 2 * DAY_MS;

    await atClock(
      () => later,
      async () => {
        await instance.tick();
        await until("the fetch ended", fetchJob, (job) => job?.state === "done");
      },
    );
    stop(null);
    assert.equal(asked.length, 1);
    assert.equal(item().note, "api-not-repeated");
  });

  it("is not paid again on the next day or after the token is saved again when X got the request and its answer was lost", async () => {
    answers = (_, { destroy }) => {
      destroy();

      return new Response();
    };
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until("the read ended", item, ({ note }) => note !== null);
    assert.deepEqual([item().note, asked.length], ["api-not-repeated", 1]);

    await tickedAt(instance, Date.now() + DAY_MS + HOUR_MS);
    await onlyTheUnpaidIsRead(Date.now() + 2 * DAY_MS);
    assert.equal(item().note, "api-not-repeated");
  });

  it("is not paid again when the process stopped during the read, another reader was chosen and the API is back", async () => {
    const { promise: stopped, resolve: stop } = Promise.withResolvers<null>();

    answers = async (path) => {
      if (path === LOOKUP) await stopped;

      return Response.json(lookup(post({ id: ROOT_ID })));
    };
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until(
      "the post was asked for",
      () => asked.length,
      (times) => times === 1,
    );
    await readerChosen("grok-bot");
    instance.database.exec("update jobs set claim_expires = 0 where kind = 'fetch'");
    await instance.tick();
    await until("the fetch ended", fetchJob, (job) => job?.state === "done");
    stop(null);
    assert.equal(item().note, "bot-not-set-up");

    await readerChosen("x-api");
    await onlyTheUnpaidIsRead(Date.now() + HOUR_MS);
  });

  it("waits for the next UTC day when the day's limit is spent, or until the owner raises it", async () => {
    instance.database.exec(
      "insert into x_api_spend (day, micros) values (?, ?)",
      utcDayOf(Date.now()),
      X_API_DAY_LIMIT_MICROS,
    );
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until(
      "the fetch waits for the budget",
      () => instance.database.rowCount("jobs", "wait_reason = 'x-api-budget'"),
      (waiting) => waiting === 1,
    );
    assert.equal(
      instance.database.count("select next_attempt_at as n from jobs where kind = 'fetch'"),
      startOfUtcDay(Date.now()) + DAY_MS,
    );
    assert.deepEqual(asked, []);

    const raised = { ...X_API_DEFAULT_LIMITS, dayLimitMicros: 2 * X_API_DAY_LIMIT_MICROS };
    const saved = (previous: typeof raised) =>
      instance.send("PUT", "/api/settings/x-api/limits", { ...raised, previous });

    assert.equal((await saved(raised)).status, 409);
    assert.equal(instance.database.rowCount("jobs", "wait_reason = 'x-api-budget'"), 1);
    assert.equal((await saved(X_API_DEFAULT_LIMITS)).status, 200);
    assert.equal(
      (await saved(X_API_DEFAULT_LIMITS)).status,
      200,
      "the same save again after a lost answer",
    );
    await until("the post was read", fetchJob, (job) => job?.state === "done");
    assert.ok(asked.length > 0);
  });

  it("is repeated when X answered nothing that it bills", async () => {
    instance.database.exec(
      "create trigger refuse_save before update of x_note on items when new.x_note is not null begin select raise(abort, 'refused'); end",
    );
    answers = () => Response.json({ title: "Unauthorized" }, { status: 401 });
    await failedOnce();
    instance.database.exec("drop trigger refuse_save");
    answers = () => Response.json(lookup(post({ id: ROOT_ID })));

    const before = asked.length;

    await retried();
    assert.ok(asked.length > before);
    assert.notEqual(item().note, "api-not-repeated");
  });
});
