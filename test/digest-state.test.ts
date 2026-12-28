import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { markAttemptsSpent } from "../src/core/digest-state/digest-marker.ts";
import { owedDigest } from "../src/core/digest-state/digest-opening.ts";
import {
  DIGEST_VIEW_COLUMNS,
  digestOn,
  hasAheadDigest,
  hasCurrentDigest,
} from "../src/core/digest-state/digest-stored.ts";
import type { DigestRule } from "../src/core/digest-state/digest-stored.ts";
import { sweepDigests } from "../src/core/digest-state/digest-sweep.ts";
import { wokenCallerDigests } from "../src/core/digest-state/digest-waiting.ts";
import { disagreementInTopic } from "../src/core/digest-state/disagreement-sql.ts";
import { itemTagsSet } from "../src/core/digest-state/item-tags.ts";
import { digestSupplied } from "../src/core/digest-state/supplied-digest.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { digests, disagreementPins, items } from "../src/core/schema/schema.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const NOW = 1_000_000;

const SWEEP = 20;

const IdSchema = z.object({ id: z.number() });

describe("the state of the Digests", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const rows = () => databaseOf(stored.file);

  const digested = async (generation: number, columns: Parameters<typeof storedItem>[1] = {}) => {
    const itemId = await storedItem(stored.db, { generation: 1, ...columns });

    await stored.db.insert(digests).values({
      itemId,
      title: "Its Digest",
      summary: "Short.",
      keyPoints: [],
      generation,
      createdAt: 1,
    });

    return itemId;
  };

  const queued = (itemId: number, nextAttemptAt: number, wait: string | null = null) => {
    rows().exec(
      "insert into jobs (kind, item_id, state, next_attempt_at, wait_reason, attempts, stale_requeues) values ('digest', ?, 'queued', ?, ?, 0, 0)",
      itemId,
      nextAttemptAt,
      wait,
    );
  };

  const dueAt = (itemId: number) =>
    rows().count("select next_attempt_at as n from jobs where item_id = ?", itemId);

  const supplied = async (itemId: number) => {
    await stored.db.batch(digestSupplied(stored.db, eq(items.id, itemId), DIGEST));
  };

  const shown = (rule: DigestRule) =>
    stored.db.select({ id: items.id }).from(items).innerJoin(digests, digestOn(rule));

  it("lets one sweep open 20 owed Digests for the Grok Bot, oldest Items first", async () => {
    rows().exec("insert into settings (id, provider) values (1, 'grok-bot')");

    const owed: Array<number> = [];

    for (let made = 0; made <= SWEEP; made += 1) owed.push(await storedItem(stored.db));

    const opened = () =>
      rows()
        .rows(IdSchema, "select item_id as id from jobs where kind = 'digest' order by item_id")
        .map(({ id }) => id);

    await sweepDigests(stored.db, NOW);
    assert.deepEqual(opened(), owed.slice(0, SWEEP));
    await sweepDigests(stored.db, NOW);
    assert.deepEqual(opened(), owed);
  });

  it("runs a waiting Digest job at once when a caller sent the Digest, and leaves the others", async () => {
    const [sent, none, held] = [
      await storedItem(stored.db),
      await storedItem(stored.db),
      await storedItem(stored.db),
    ];
    const later = NOW + MINUTE_MS;

    queued(sent, later);
    queued(none, later);
    queued(held, later, "grok-bot");
    await supplied(sent);
    await supplied(held);

    for (const itemId of [sent, none, held]) {
      await wokenCallerDigests(stored.db, { itemId, now: NOW });
    }

    assert.deepEqual(
      [sent, none, held].map((itemId) => dueAt(itemId)),
      [NOW, later, later],
    );
  });

  it("owes another Digest when a caller sent one that the ended attempt did not see", async () => {
    const itemId = await storedItem(stored.db);
    const opens = async (attemptSupplied: number | null) => {
      rows().exec("delete from jobs");
      await owedDigest(stored.db, { itemId, attemptSupplied });

      return rows().rowCount("jobs", "kind = 'digest' and item_id = ?", itemId);
    };

    assert.equal(await opens(null), 0);
    await supplied(itemId);

    const id = rows().count("select id as n from supplied_digests");

    assert.deepEqual([await opens(null), await opens(id), await opens(id + 1)], [1, 0, 1]);
  });

  it("counts a Digest of an older text as current, but not one of a text that is still to be saved", async () => {
    const [older, same, ahead] = [await digested(0), await digested(1), await digested(2)];

    for (const [id, current] of [
      [older, true],
      [same, true],
      [ahead, false],
    ] as const) {
      assert.equal(await guardHolds(stored.db, hasCurrentDigest(id)), current);
      assert.equal(await guardHolds(stored.db, hasAheadDigest(id)), !current);
    }

    assert.deepEqual(
      (await shown("current")).map(({ id }) => id),
      [older, same],
    );
    assert.deepEqual(
      (await shown("stored")).map(({ id }) => id),
      [older, same, ahead],
    );
  });

  it("fails with the reason of the last attempt, not of an earlier one", async () => {
    const itemId = await storedItem(stored.db);

    queued(itemId, NOW);

    const job = rows().count("select id as n from jobs");

    for (const refusal of ["unreachable", "no-json"]) {
      rows().exec(
        "insert into ai_tasks (kind, item_id, job_id, inputs, input_revision, executor, deadline, state, refusal, purpose) values ('digest', ?, ?, '{}', 1, 'openai-compatible', 1, 'failed', ?, 'work')",
        itemId,
        job,
        refusal,
      );
    }

    await stored.db.batch([
      markAttemptsSpent(stored.db, { id: job, itemId, attemptSupplied: null }),
    ]);
    assert.deepEqual(
      await stored.db
        .select({ marker: items.digestMarker })
        .from(items)
        .where(eq(items.id, itemId)),
      [{ marker: "answer-unusable" }],
    );
  });

  it("reads as pending while a job is open, also after an earlier failure", async () => {
    const itemId = await storedItem(stored.db, { digestMarker: "gave-up" });
    const outcome = async () => {
      const [row] = await stored.db
        .select({
          outcome: DIGEST_VIEW_COLUMNS.digestOutcome,
          failure: DIGEST_VIEW_COLUMNS.digestFailure,
        })
        .from(items)
        .where(eq(items.id, itemId));

      return row;
    };

    assert.deepEqual(await outcome(), { outcome: "failed", failure: "gave-up" });
    queued(itemId, NOW);
    assert.deepEqual(await outcome(), { outcome: "pending", failure: null });
  });

  it("gives an Item only the Tags of its new Digest, and leaves the Tags of others", async () => {
    const [itemId, beside] = [await storedItem(stored.db), await storedItem(stored.db)];

    rows().script(`
      insert into tags (id, key, name) values (1, 'old', 'Old'), (2, 'kept', 'Kept'), (3, 'new', 'New');
      insert into item_tags (item_id, tag_id) values (${String(itemId)}, 1), (${String(itemId)}, 2), (${String(beside)}, 1);
    `);
    await stored.db.batch(itemTagsSet(stored.db, itemId, '["kept","new"]'));

    const tagsOf = (id: number) =>
      rows()
        .rows(IdSchema, "select tag_id as id from item_tags where item_id = ? order by 1", id)
        .map(({ id: tag }) => tag);

    assert.deepEqual([tagsOf(itemId), tagsOf(beside)], [[2, 3], [1]]);
  });

  it("counts a disagreement for a Topic only when both Items are in it, with the Digests it was found in", async () => {
    rows().script("insert into topics (id, key, name) values (1, 'one', 'One'), (2, 'two', 'Two')");

    const [low, high] = [await digested(1, { topicId: 1 }), await digested(1, { topicId: 1 })];
    const [first, second] = await stored.db.select({ id: digests.id }).from(digests);

    assert.ok(first !== undefined && second !== undefined);
    await stored.db.insert(disagreementPins).values({
      lowItemId: low,
      highItemId: high,
      lowDigest: first.id,
      highDigest: second.id,
      reason: "They disagree.",
      createdAt: 1,
    });

    const counted = async (topicId: number) =>
      (
        await stored.db
          .select({ one: sql<number>`1` })
          .from(disagreementPins)
          .where(disagreementInTopic(topicId))
      ).length;

    assert.deepEqual([await counted(1), await counted(2)], [1, 0]);
    rows().exec("update items set topic_id = 2 where id = ?", high);
    assert.deepEqual([await counted(1), await counted(2)], [0, 0]);
    rows().exec("update items set topic_id = 1 where id = ?", high);

    for (const [changed, digest] of [
      [low, first.id],
      [high, second.id],
    ] as const) {
      const named = (id: number) => {
        rows().exec("update digests set id = ? where item_id = ?", id, changed);
      };

      named(digest + 100);
      assert.equal(await counted(1), 0);
      named(digest);
      assert.equal(await counted(1), 1);
    }
  });
});
