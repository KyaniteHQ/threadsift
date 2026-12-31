import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { X_API_USAGE_READ_MICROS } from "../src/core/contract/x-api-contract.ts";
import { settledReservation } from "../src/features/x/core/x-check-charge.ts";
import { Instance } from "./instance.ts";
import { listening } from "./loopback-server.ts";

const DAY = "2026-12-25";

const BEFORE = 10_000_000;

const RESERVED = 500_000;

describe("what a paid X check counts once X tells the balance again", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it.each([
    { case: "the balance fell", after: 9.9, counted: 100_000 + X_API_USAGE_READ_MICROS },
    { case: "the balance is the same", after: 10, counted: X_API_USAGE_READ_MICROS },
    { case: "the balance rose, because credit was bought meanwhile", after: 20, counted: RESERVED },
  ])("counts $counted micros when $case", async ({ after, counted }) => {
    const server = await listening(() => Response.json({ data: { total_balance: after } }));

    try {
      instance.database.exec("delete from x_api_spend");
      instance.database.exec(
        "insert into x_api_spend (day, micros, check_micros) values (?, 0, ?)",
        DAY,
        RESERVED,
      );
      instance.database.exec(
        "insert or replace into x_checks (id, trigger, run, state, job_name, started_at, touched_at, ended_at, slice, ids, looked, removed, refreshed, attempts, reserved_micros, reserved_day, balance_micros) values (1, 'schedule', 'run', 'done', 'job', 1, 1, 1, 'all', 0, 0, 0, 0, 0, ?, ?, ?)",
        RESERVED,
        DAY,
        BEFORE,
      );
      await settledReservation(
        instance.core.db,
        {
          trigger: "schedule",
          run: "run",
          balanceMicros: BEFORE,
          reservedMicros: RESERVED,
          reservedDay: DAY,
        },
        {
          request: fetch,
          origin: server.url,
          token: "synthetic",
          signal: new AbortController().signal,
          held: () => Promise.resolve(),
        },
      );
      assert.equal(instance.database.count("select check_micros as n from x_api_spend"), counted);
    } finally {
      await server.stop();
    }
  });
});
