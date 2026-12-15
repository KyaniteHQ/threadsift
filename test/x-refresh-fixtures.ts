import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import type { Instance } from "./instance.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import type { CountedRun } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import { authored } from "./x-thread-fixtures.ts";
import { allJudged, storedForVerification, valueOf } from "./x-verify-stored-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

const EDITED = Array.from({ length: 22 }, (_, index) =>
  String(1_000_000_000_000_000_100n + BigInt(index)),
);
const NEWLY_EDITED = "1000000000000000130";
const RACED = "1000000000000000131";
const OPENED_BY_THE_CHECK = 10;
const ones = (length: number) => Array.from({ length }, () => 1);
const FIRST_GROUP = 20;
const LEASE_CLAIM = 1;

interface Around {
  readonly before?: (call: number) => Promise<void>;
  readonly after?: () => void;
}

async function aroundBatches<Answer>(
  t: TestContext,
  instance: Instance,
  { before, after }: Readonly<Around>,
  run: () => Promise<Answer>,
): Promise<Answer> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let calls = 0;
  const wrapped = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    calls += 1;
    await before?.(calls);

    const results = await batch(...args);

    after?.();

    return results;
  });

  try {
    return await run();
  } finally {
    wrapped.mock.restore();
  }
}

async function heldAfterFirstRefresh<Answer>(
  t: TestContext,
  instance: Instance,
  refresh: () => Promise<Answer>,
): Promise<Answer> {
  const opened = () => instance.database.rowCount("jobs", "kind = 'fetch'");
  const before = opened();
  let holding = false;

  try {
    return await aroundBatches(
      t,
      instance,
      {
        after: () => {
          if (!holding && opened() > before) {
            holding = true;
            instance.database.exec(HOLD_LIBRARY);
          }
        },
      },
      refresh,
    );
  } finally {
    instance.database.exec(RELEASE_LIBRARY);
  }
}

function pastedBeforeRefreshWrite(
  t: TestContext,
  instance: Instance,
  statusId: string,
  refresh: () => Promise<Applied>,
): Promise<Applied> {
  const { database } = instance;

  return aroundBatches(
    t,
    instance,
    {
      before: async (call) => {
        if (call !== LEASE_CLAIM + 1) return;

        await xClient(instance).saved({
          url: xAddressOf(statusId),
          content: JSON.stringify(authored(statusId)),
        });
        database.exec(
          "update items set reason = 'rate-limited' where normalized_url = ?",
          `https://x.com/i/status/${statusId}`,
        );
      },
    },
    refresh,
  );
}

const closedFetch = (instance: Instance, itemId: number) => {
  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = 'fetch' and item_id = ?",
    itemId,
  );
};

export async function refreshResumed(t: TestContext, instance: Instance): Promise<void> {
  const { database } = instance;
  const stored = EDITED.map((statusId) => ({
    statusId,
    itemId: insertedXItem(instance, statusId),
  }));
  const itemIds = stored.map(({ itemId }) => itemId);
  const downloadedAt = Date.now();
  const results = [...EDITED, NEWLY_EDITED];
  const run = startedRun(instance);
  const refresh = (existing: CountedRun | null, ...statusIds: ReadonlyArray<string>) =>
    appliedUnderLease(
      instance,
      statusIds.map((id) => ({ id, action: "rehydrate" })),
      downloadedAt + HOUR_MS,
      downloadedAt,
      existing,
    );
  const fetches = (ids: ReadonlyArray<number>) =>
    ids.map((itemId) => database.rowCount("jobs", "kind = 'fetch' and item_id = ?", itemId));

  assert.deepEqual(await heldAfterFirstRefresh(t, instance, () => refresh(run, ...results)), {
    kind: "held",
  });

  assert.deepEqual(run.counts(), { removed: 0, refreshed: FIRST_GROUP });

  const firstCounts = fetches(itemIds);

  assert.ok(firstCounts.every((count) => count === 0 || count === 1));
  assert.equal(firstCounts.filter((count) => count === 1).length, FIRST_GROUP);

  const committed = stored.filter((_, index) => firstCounts[index] === 1);
  const left = stored.filter((_, index) => firstCounts[index] === 0);
  const [kept, , , , , , , , gaveUp, handedOff] = committed;
  const [pasted, readBefore] = left;

  assert.ok(
    kept !== undefined &&
      gaveUp !== undefined &&
      handedOff !== undefined &&
      pasted !== undefined &&
      readBefore !== undefined,
  );

  const stamped = committed.slice(OPENED_BY_THE_CHECK);

  stamped.forEach(({ itemId }) => {
    database.exec("update items set fetched_at = ? where id = ?", downloadedAt + 1, itemId);
    closedFetch(instance, itemId);
  });
  closedFetch(instance, gaveUp.itemId);
  closedFetch(instance, handedOff.itemId);

  const handedOffThread = valueOf(handedOff.statusId);

  await storedForVerification(instance, handedOff.itemId, handedOff.statusId, handedOffThread, {
    judged: allJudged(handedOffThread),
    waiting: true,
  });
  database.exec(
    "update jobs set next_attempt_at = ? where kind = 'x_verify' and item_id = ?",
    downloadedAt + HOUR_MS,
    handedOff.itemId,
  );

  await xClient(instance).saved({
    url: xAddressOf(pasted.statusId),
    content: JSON.stringify(authored(pasted.statusId)),
  });

  assert.ok(
    database.count("select fetched_at as n from items where id = ?", pasted.itemId) > downloadedAt,
  );
  database.exec("update items set fetched_at = ? where id = ?", downloadedAt, readBefore.itemId);
  database.exec("update items set reason = 'rate-limited' where id = ?", kept.itemId);

  const newlyEdited = insertedXItem(instance, NEWLY_EDITED);

  const reopened = [gaveUp.itemId, readBefore.itemId, newlyEdited];

  assert.deepEqual(await refresh(run, ...results), {
    kind: "applied",
    removed: 0,
    refreshed: FIRST_GROUP + reopened.length,
  });
  run.end();
  assert.deepEqual(
    fetches([...committed, ...left, { itemId: newlyEdited }].map(({ itemId }) => itemId)),
    [...ones(8), 2, 1, ...ones(FIRST_GROUP - OPENED_BY_THE_CHECK), 0, 1, 1],
  );
  assert.equal(database.rowCount("jobs", "kind = 'x_verify' and item_id = ?", handedOff.itemId), 1);
  assert.equal(database.rowCount("items", "id = ? and reason = 'rate-limited'", kept.itemId), 1);

  const raced = insertedXItem(instance, RACED);

  assert.deepEqual(await pastedBeforeRefreshWrite(t, instance, RACED, () => refresh(null, RACED)), {
    kind: "applied",
    removed: 0,
    refreshed: 0,
  });

  assert.ok(database.count("select fetched_at as n from items where id = ?", raced) > downloadedAt);
  assert.deepEqual(fetches([raced]), [0]);
  assert.equal(database.rowCount("items", "id = ? and reason = 'rate-limited'", raced), 1);
}
