import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, beforeEach, expect, it } from "vitest";
import { z } from "zod";

import { DAY_MS, HOUR_MS } from "../src/core/contract/time-units.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { ROOT_ID, lookup, post, searchPage } from "./x-api-fixtures.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";

const LINKS = 5;

const ReadSchema = z.object({
  state: z.string(),
  wait_reason: z.string().nullable(),
  due_in: z.number(),
  x_note: z.string().nullable(),
  fetch_result: z.string().nullable(),
});

let instance: Instance;
let server: Awaited<ReturnType<typeof listening>>;
let searchesMayEnd: Promise<void>;
let endSearches: () => void;

beforeEach(async () => {
  ({ promise: searchesMayEnd, resolve: endSearches } = Promise.withResolvers<void>());
  server = await listening(async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/2/tweets/search")) {
      await searchesMayEnd;

      return Response.json(searchPage([]));
    }

    const id = pathname.split("/").at(-1) ?? "";

    return Response.json(lookup(post({ id, conversationId: id, replyCount: 1 })));
  });
  instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });
  await instance.setUp();
});

afterEach(async () => {
  endSearches();
  await instance.close();
  await server.stop();
});

const reads = (except = 0) =>
  instance.database.rows(
    ReadSchema,
    "select state, wait_reason, next_attempt_at - ? as due_in, x_note, fetch_result from jobs join items on items.id = item_id where jobs.kind = 'fetch' and items.id <> ?",
    Date.now(),
    except,
  );

const spentToday = (micros: number) => {
  instance.database.exec(
    "insert into x_api_spend (day, micros) values (?, ?) on conflict (day) do update set micros = excluded.micros",
    new Date().toISOString().slice(0, "YYYY-MM-DD".length),
    micros,
  );
};

const otherReadWithAnswers = () => {
  const statusId = String(BigInt(ROOT_ID) + 900n);
  const itemId = insertedXItem(instance, statusId);
  const now = Date.now();

  instance.database.exec(
    "insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at, claim_expires) values ('fetch', ?, ?, 'running', 0, 0, ?, ?)",
    itemId,
    xAddressOf(statusId),
    now,
    now + HOUR_MS,
  );
  instance.database.exec(
    "insert into x_api_answers (job_id, position, request, answer) select max(id), 0, '{}', '{}' from jobs",
  );
  instance.database.exec(
    "insert into x_api_item_spend (item_id, day, micros) select item_id, ?, 35000 from jobs",
    new Date(now).toISOString().slice(0, "YYYY-MM-DD".length),
  );

  return itemId;
};

it("reads every post in full once the searches that held the day's room have ended", async () => {
  const saved = await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });
  assert.equal(saved.status, 200);
  spentToday(1_000_000);

  for (let n = 0n; n < BigInt(LINKS); n += 1n) {
    const id = String(BigInt(ROOT_ID) + n * 100n);
    const answer = await instance.send("POST", "/api/v1/items", {
      url: `https://x.com/reader_one/status/${id}`,
    });

    assert.equal(answer.status, 201);
  }

  await until(
    "the day's room is held",
    () => instance.database.count("select coalesce(max(micros), 0) as n from x_api_spend"),
    (micros) => micros > 2_000_000,
  );
  expect(reads().every(({ due_in }) => due_in < DAY_MS)).toBe(true);
  await sleep(1500);
  expect(reads().every(({ due_in }) => due_in < DAY_MS)).toBe(true);
  endSearches();

  await until(
    "every read has ended",
    reads,
    (rows) => rows.every(({ state }) => state === "done"),
    30_000,
  );

  expect(reads().map(({ x_note, fetch_result }) => [x_note, fetch_result])).toEqual(
    Array.from({ length: LINKS }, () => [null, "ok"]),
  );
});

it.each([
  { others: "no other read runs", running: false },
  { others: "the other read has its answers and waits for no more", running: true },
])("does not wait for room that nothing will free when $others", async ({ running }) => {
  endSearches();
  assert.equal(
    (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
    200,
  );
  const other = running ? otherReadWithAnswers() : undefined;

  spentToday(2_700_000);

  const url = `https://x.com/reader_one/status/${ROOT_ID}`;

  assert.equal((await instance.send("POST", "/api/v1/items", { url })).status, 201);
  await until(
    "the read has ended",
    () => reads(other),
    (rows) => rows.every(({ state }) => state === "done"),
    10_000,
  );
  assert.deepEqual(
    reads(other).map(({ x_note, fetch_result }) => [x_note, fetch_result]),
    [[null, "ok"]],
  );
});
