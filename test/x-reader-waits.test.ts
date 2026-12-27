import assert from "node:assert/strict";

import { afterEach, beforeEach, it } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { until } from "./library-fixtures.ts";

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
  ];

const CASES = CHANGES.flatMap(([change, method, path, body]) =>
  ["x-api-budget", "x-api-rate"].map((wait) => [change, wait, { method, path, body }] as const),
);

it.for(CASES)("%s starts a fetch that waits for %s", async ([, wait, { method, path, body }]) => {
  instance.database.exec(
    "insert into jobs (id, kind, item_id, address, state, next_attempt_at, wait_reason) values (?, 'fetch', 1, 'https://x.com/i/status/1', 'queued', ?, ?)",
    JOB,
    FAR,
    wait,
  );

  const answer = await instance.send(method, path, body);

  assert.equal(answer.status, 200, answer.body);
  await until(
    "the fetch has started",
    () => jobRow(instance, JOB),
    ({ wait_reason: reason }) => reason === null,
    3000,
  );
});
