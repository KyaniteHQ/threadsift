import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { saveBot, selectGrokBot } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const JobSchema = z.object({ due: z.number(), wait: z.string().nullable() });

describe("a Digest that waits for the Grok Bot when X removes a post it was made from", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterEach(() => instance.close());

  it.each([
    { part: "quoted", post: 1_000_000_000_000_010_000n },
    { part: "kept", post: 1_000_000_000_000_020_000n },
  ] as const)("is due at once after the $part post is gone", async ({ part, post }) => {
    const item = await fullXItem(instance, post);
    const { exec, rows } = instance.database;

    await saveBot(instance);
    await selectGrokBot(instance);
    exec("update jobs set state = 'done', claim_expires = null");

    const later = Date.now() + HOUR_MS;

    exec("update items set generation = generation + 1 where id = ?", item.itemId);
    exec(
      "insert into jobs (kind, item_id, state, wait_reason, next_attempt_at, attempts, attempt_generation, stale_requeues) select 'digest', id, 'queued', 'grok-bot', ?, 0, generation, 0 from items where id = ?",
      later,
      item.itemId,
    );
    exec(
      "insert into ai_tasks (kind, item_id, job_id, inputs, input_revision, executor, deadline, state, sent_at, purpose) select 'digest', item_id, id, '{}', 1, 'grok-bot', ?, 'running', 1, 'work' from jobs where kind = 'digest' and state = 'queued'",
      later,
    );

    await appliedUnderLease(instance, [{ action: "delete", id: item[part] }], Date.now());

    const waiting = rows(
      JobSchema,
      "select next_attempt_at as due, wait_reason as wait from jobs where kind = 'digest' and item_id = ? and state <> 'done'",
      item.itemId,
    );

    assert.ok(waiting.every(({ due }) => due <= Date.now()));
    assert.ok(
      waiting.length > 0 ||
        instance.database.rowCount("digests", "item_id = ?", item.itemId) > 0 ||
        instance.database.rowCount(
          "jobs",
          "kind = 'digest' and item_id = ? and next_attempt_at < ?",
          item.itemId,
          later,
        ) > 0,
    );
  });
});
