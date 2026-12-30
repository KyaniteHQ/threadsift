import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { sweepDigests } from "../src/core/digest-state/digest-sweep.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";

const NOW = 1_800_000_000_000;

const OpenSchema = z.object({ item: z.number() });

describe("a Tidying starts", () => {
  let stored: ReturnType<typeof instanceDatabase>;
  let rows: ReturnType<typeof databaseOf>;

  beforeEach(() => {
    stored = instanceDatabase();
    rows = databaseOf(stored.file);
    rows.exec("insert into settings (id, provider) values (1, 'grok-bot')");
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const digests = (from: number, to: number, at: number) => {
    const ids = `with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(to)})`;

    rows.script(`
      ${ids} insert into items (id, source, kind, normalized_url, original_url, saved_at) select i, 'other', 'link', 'https://a.example/' || i, 'https://a.example/' || i, 1 from n;
      ${ids} insert into digests (id, item_id, title, key_points, generation, created_at) select i, i, 'T', '[]', 0, ${String(at)} from n;`);
  };

  const opened = async (now: number, sweeps = 1) => {
    const last = rows.count("select coalesce(max(id), 0) as n from jobs");

    await Promise.all(Array.from({ length: sweeps }, () => sweepDigests(stored.db, now)));

    return rows
      .rows(OpenSchema, "select item_id as item from jobs where kind = 'tidy' and id > ?", last)
      .map(({ item }) => item);
  };

  const ended = () => {
    rows.exec("update jobs set state = 'done'");
  };

  const lastRun = (at: number) => {
    rows.exec("insert into scheduled_runs (task, last_run_at) values ('tidy', ?)", at);
  };

  it("with the tenth Digest of a new library, once, about the newest Item", async () => {
    digests(1, 9, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW), []);
    digests(10, 10, NOW - HOUR_MS);

    assert.deepEqual(await opened(NOW, 2), [10]);
    assert.equal(rows.rowCount("scheduled_runs", "task = 'tidy'"), 1);
    assert.deepEqual(await opened(NOW + MINUTE_MS), []);
  });

  it("with the fifth Digest since the last one, a day after it at the earliest", async () => {
    digests(1, 10, NOW - 2 * DAY_MS);
    lastRun(NOW - DAY_MS);
    digests(11, 14, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW), []);
    digests(15, 15, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW - 1), []);
    assert.deepEqual(await opened(NOW), [15]);
  });

  it("10 minutes after the last Digest, also when that one is not the newest row", async () => {
    digests(1, 11, NOW - 10 * MINUTE_MS + 1);
    digests(12, 12, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW), []);
    assert.deepEqual(await opened(NOW + 1), [12]);
  });

  it("not a second time for the same Digests, also when the first one failed", async () => {
    digests(1, 12, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW), [12]);
    ended();
    assert.deepEqual(await opened(NOW + 3 * DAY_MS), []);
  });

  it("not while a pick of Related Items is open", async () => {
    digests(1, 12, NOW - HOUR_MS);
    rows.exec(
      "insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('related_pick', 3, 'queued', 9e15, 0, 0)",
    );
    assert.deepEqual(await opened(NOW), []);
    ended();
    assert.deepEqual(await opened(NOW), [12]);
  });

  it("not while the one before is open", async () => {
    digests(1, 12, NOW - HOUR_MS);
    assert.deepEqual(await opened(NOW), [12]);
    digests(13, 20, NOW + HOUR_MS);
    assert.deepEqual(await opened(NOW + 2 * DAY_MS), []);
    ended();
    assert.deepEqual(await opened(NOW + 2 * DAY_MS), [20]);
  });

  it.each([
    { name: "without a Provider", script: "delete from settings" },
    {
      name: "during a Restore",
      script:
        "insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (1, 'uploading', '{}', 1, 1, 1, 1); update restores set state = 'running', phase = 'check'",
    },
  ])("not $name", async ({ script }) => {
    digests(1, 12, NOW - HOUR_MS);
    rows.script(script);
    assert.deepEqual(await opened(NOW), []);
    assert.equal(rows.rowCount("scheduled_runs"), 0);
  });
});
