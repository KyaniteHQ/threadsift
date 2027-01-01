import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { DAY_MS, HOUR_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { X_API_DAY_LIMIT_MICROS } from "../src/core/contract/x-api-contract.ts";
import { itemSpentOn, utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { atClock } from "./clock-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobLoopIdle, tickedAt, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { ROOT_ID, lookup, post, searchPage, user } from "./x-api-fixtures.ts";
import { X_API_DEFAULT_LIMITS } from "./x-check-fixtures.ts";

const LINK = `https://x.com/reader_one/status/${ROOT_ID}`;

const LOOKUP = `/2/tweets/${ROOT_ID}`;

const SEARCH = "/2/tweets/search/all";

const REPLY_ID = "1900000000000000101";

const REPLY = post({ id: REPLY_ID, authorId: "72", repliedTo: ROOT_ID });

const USERS = [user("72", "reader_two")];

const answered = () => Response.json(lookup(post({ id: ROOT_ID, replyCount: 1 })));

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

  const posts = () => instance.database.rowCount("items", `post_text = 'Post ${ROOT_ID}'`);

  const kept = () => instance.database.rowCount("x_api_answers");

  const refusesSaves = () => {
    instance.database.exec(
      "create trigger refuse_save before update of fetched_at on items when new.fetched_at is not null begin select raise(abort, 'refused'); end",
    );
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

  it("is not paid again when the save failed, because the kept answers are stored", async () => {
    refusesSaves();
    await failedOnce();

    const paid = asked.length;
    const spent = await itemSpentOn(instance.core.db, item().id, utcDayOf(Date.now()));

    assert.ok(paid > 0 && spent > 0);
    instance.database.exec("drop trigger refuse_save");
    await retried();
    assert.equal(asked.length, paid);
    assert.equal(await itemSpentOn(instance.core.db, item().id, utcDayOf(Date.now())), spent);
    assert.deepEqual([item().note, posts(), kept()], [null, 1, 0]);
  });

  it("is not paid again when the version that paid kept no answer, and Try again reads the post", async () => {
    refusesSaves();
    await failedOnce();
    instance.database.exec("drop trigger refuse_save");
    instance.database.exec("delete from x_api_answers");

    const paid = asked.length;

    await retried();
    assert.deepEqual([asked.length, item().note, posts()], [paid, "api-not-repeated", 0]);

    await instance.send("POST", "/api/v1/items", { url: LINK });
    await until("the post was read", item, ({ note }) => note === null);
    assert.equal(posts(), 1);
  });

  it("goes on with the calls that X did not bill", async () => {
    refusesSaves();
    answers = (path) => (path === LOOKUP ? answered() : new Response("no", { status: 401 }));
    await failedOnce();
    assert.deepEqual([asked, kept()], [[LOOKUP, SEARCH], 1]);

    instance.database.exec("drop trigger refuse_save");
    answers = (path) => (path === LOOKUP ? answered() : Response.json(searchPage([REPLY], USERS)));
    await retried();
    assert.deepEqual(asked, [LOOKUP, SEARCH, SEARCH]);
    assert.deepEqual([item().note, posts(), kept()], [null, 1, 0]);
    assert.equal(instance.database.rowCount("thread_comments", `body = 'Post ${REPLY_ID}'`), 1);
  });

  it("stores the answers that came after a lost one, and sends nothing more", async () => {
    refusesSaves();
    answers = (path) => (path === LOOKUP ? answered() : Response.json(searchPage([REPLY], USERS)));
    await failedOnce();
    assert.equal(kept(), 2);
    instance.database.exec("drop trigger refuse_save");
    instance.database.exec("update x_api_answers set position = 2 where position = 1");
    instance.database.exec(
      `insert into x_api_answers (job_id, position, request) select job_id, 1, '{"step":"author","worst":{"posts":10,"users":1}}' from x_api_answers where position = 0`,
    );
    await retried();
    assert.deepEqual(asked, [LOOKUP, SEARCH]);
    assert.deepEqual([item().note, posts(), kept()], ["api-replies-unanswered", 1, 0]);
    assert.equal(instance.database.rowCount("thread_comments", `body = 'Post ${REPLY_ID}'`), 1);
  });

  it("stores what was read when the process stopped during a later call, and does not pay for that call again", async () => {
    const { promise: stopped, resolve: stop } = Promise.withResolvers<null>();

    answers = async (path) => {
      if (path === LOOKUP) return answered();

      await stopped;

      return Response.json(searchPage([REPLY], USERS));
    };
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until(
      "the replies were asked for",
      () => asked.length,
      (times) => times === 2,
    );
    instance.database.exec("update jobs set claim_expires = 0 where kind = 'fetch'");

    const ticked = instance.tick();

    await until("the fetch ended", fetchJob, (job) => job?.state === "done");
    stop(null);
    await ticked;
    await jobLoopIdle(instance);
    assert.deepEqual(asked, [LOOKUP, SEARCH]);
    assert.deepEqual([item().note, posts(), kept()], ["api-replies-unanswered", 1, 0]);
  });

  it("sends each call once when a second run takes the job while the first still reads", async () => {
    const { promise: stopped, resolve: stop } = Promise.withResolvers<null>();

    answers = async (path) => {
      if (path !== LOOKUP) return Response.json(searchPage([REPLY], USERS));

      await stopped;

      return answered();
    };
    assert.equal((await instance.send("POST", "/api/v1/items", { url: LINK })).status, 201);
    await until(
      "the post was asked for",
      () => asked.length,
      (times) => times === 1,
    );
    instance.database.exec("update jobs set claims = claims + 1 where kind = 'fetch'");
    stop(null);
    await until(
      "the answer is kept",
      () => instance.database.rowCount("x_api_answers", "answer is not null"),
      (answersKept) => answersKept === 1,
    );
    instance.database.exec("update jobs set claim_expires = 0 where kind = 'fetch'");
    await instance.tick();
    await jobLoopIdle(instance);
    assert.deepEqual([asked, posts(), item().note], [[LOOKUP, SEARCH], 1, null]);
  });

  it("is not opened by itself in a restored library, where the charge is not recorded", async (t) => {
    const paidFor = ["bot-not-set-up", "x-post-absent", null, null];

    for (const [at, note] of paidFor.entries()) {
      const url = `https://x.com/i/status/190000000000000040${String(at)}`;

      instance.database.exec(
        "insert into items (source, kind, normalized_url, original_url, saved_at, fetch_result, x_note) values ('x', 'x-post', ?1, ?1, 1, 'not-requested', ?2)",
        url,
        note,
      );
    }
    instance.database.exec(
      "insert into x_api_item_spend (item_id, day, micros) select id, '2026-01-01', 5000 from items where normalized_url not like '%2'",
    );

    const target = await fresh(t);

    await restoredVersion(target, await exportedZip(instance));
    assert.deepEqual(
      target.database
        .rows(ItemSchema, "select id, x_note as note from items order by normalized_url")
        .map(({ note }) => note),
      ["api-not-repeated", "x-post-absent", null, "api-not-repeated"],
    );
  });

  it("is not paid again when the UTC day changed before the retry", async () => {
    refusesSaves();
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
    assert.deepEqual([item().note, posts()], [null, 1]);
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
