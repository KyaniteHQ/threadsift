import assert from "node:assert/strict";

import { afterEach, beforeEach, it } from "vitest";

import { UNREACHABLE_ADDRESS } from "./bot-task-fixtures.ts";
import { KEY, PATH } from "./grok-bot-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";

const JOB = 7;

const FAR = 9_000_000_000_000;

let instance: Instance;

beforeEach(async () => {
  instance = await Instance.start({ secretKey: SECRET_KEY });
  await instance.setUp();
  instance.database.exec(
    "insert into items (id, source, kind, normalized_url, original_url, saved_at) values (1, 'x', 'x-post', 'https://x.com/i/status/1', 'https://x.com/i/status/1', 1)",
  );
});

afterEach(() => instance.close());

const CHANGES: ReadonlyArray<readonly [change: string, method: string, path: string, body: Json]> =
  [
    ["another reader for X", "PUT", "/api/settings/x", { reader: "grok-bot" }],
    ["a saved X API token", "PUT", "/api/settings/x-api", { token: "synthetic" }],
    ["a removed X API token", "DELETE", "/api/settings/x-api", null],
    ["a first Grok Bot", "PUT", PATH, { webhookUrl: UNREACHABLE_ADDRESS, key: KEY }],
  ];

const CASES = CHANGES.flatMap(([change, method, path, body]) =>
  ["x-api-budget", "x-api-rate"].map((wait) => [change, wait, { method, path, body }] as const),
);

function fetchWaitingFor(wait: string): void {
  instance.database.exec(
    "insert into jobs (id, kind, item_id, address, state, next_attempt_at, wait_reason, attempts, stale_requeues) values (?, 'fetch', 1, 'https://x.com/i/status/1', 'queued', ?, ?, 0, 0)",
    JOB,
    FAR,
    wait,
  );
}

it.for(CASES)("%s starts a fetch that waits for %s", async ([, wait, { method, path, body }]) => {
  fetchWaitingFor(wait);

  const answer = await instance.send(method, path, body);

  assert.equal(answer.status, 200, answer.body);
  await until(
    "the fetch has started",
    () => jobRow(instance, JOB),
    ({ wait_reason: reason }) => reason !== wait,
    3000,
  );
});

it("a first Grok Bot leaves a fetch waiting when the X API is the chosen reader", async () => {
  instance.database.exec("insert into x_settings (id, reader) values (1, 'x-api')");
  fetchWaitingFor("x-api-rate");

  const answer = await instance.send("PUT", PATH, { webhookUrl: UNREACHABLE_ADDRESS, key: KEY });

  assert.equal(answer.status, 200, answer.body);
  assert.equal(jobRow(instance, JOB).next_attempt_at, FAR);
});

it("reads again at once when the reader was changed while the X API answered that it is busy", async (t) => {
  const { promise: held, resolve: answerNow } = Promise.withResolvers<null>();
  let asked = 0;
  const server = await listening(async () => {
    asked += 1;
    await held;

    return new Response("{}", { status: 429 });
  });

  const reading = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

  t.onTestFinished(async () => {
    answerNow(null);
    await reading.close();
    await server.stop();
  });

  await reading.setUp();
  await reading.send("PUT", "/api/settings/x-api", { token: "synthetic" });
  await reading.send("POST", "/api/items", { url: "https://x.com/reader_one/status/20" });
  await until(
    "the X API was asked",
    () => asked,
    (times) => times === 1,
  );

  const answer = await reading.send("PUT", "/api/settings/x", { reader: "grok-bot" });

  assert.equal(answer.status, 200, answer.body);
  answerNow(null);
  await until(
    "the fetch ended with the new reader",
    () => reading.database.rowCount("items", "x_note = 'bot-not-set-up'"),
    (items) => items === 1,
    5000,
  );
  assert.equal(asked, 1);
});
