import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import type { CheckLease } from "../src/features/x/core/x-check-lease.ts";
import { checkNow, checkView } from "../src/features/x/core/x-check.ts";
import type { Instance } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { UNRECORDED_RUN, appliedBy, manualRun } from "./x-lease-apply.ts";
import type { CountedRun } from "./x-lease-apply.ts";
import { evictedSeen } from "./x-lease-evicted.ts";
import { lostSeen } from "./x-lease-lost.ts";
import { stampedSeen } from "./x-lease-stamped.ts";
import { filedXItem, withdrawalStates } from "./x-withdraw-fixtures.ts";

const WINDOW_MS = 16 * 60_000;
const LEASED = "1000000000000000015";
const CRASHED = "1000000000000000016";
const CHECKED = "1000000000000000017";
const FENCED = "1000000000000000018";
const REFRESHED = "1000000000000000019";
const REPLIED = "1000000000000000020";
const REPLY = "1000000000000000021";

type Results = Parameters<typeof appliedBy>[1];

export async function leaseSeen(t: TestContext, instance: Instance, now: number) {
  const { core } = instance;
  const { db } = core;
  const seen = new Set<string>();
  const holders = () =>
    instance.database
      .rows(
        z.object({ last_run_at: z.number() }),
        "select last_run_at from scheduled_runs where task in (select value from json_each(?)) order by last_run_at",
        JSON.stringify([...seen]),
      )
      .map(({ last_run_at }) => (last_run_at - now) / WINDOW_MS);
  const leased = <Result>(at: number, work: (lease: Readonly<CheckLease>) => Promise<Result>) =>
    underCheckLease(db, at, (lease) => {
      seen.add(lease.task);

      return work(lease);
    });
  const stored = (id: string) => filedXItem(instance, insertedXItem(instance, id));
  const applying = (results: Results, at: number, fence: CountedRun["fence"]) =>
    appliedBy(instance, results, at, fence);
  const deleting = (id: string, at: number, fence: CountedRun["fence"]) =>
    applying([{ id, action: "delete" }], at, fence);
  const taking = async (at: number, finish: Promise<void>) => {
    const taken = Promise.withResolvers<void>();
    const done = leased(at, () => {
      taken.resolve();

      return finish;
    });

    await Promise.race([taken.promise, done]);

    return { done };
  };

  const leasedItem = await stored(LEASED);
  const crashed = await stored(CRASHED);
  const checked = await stored(CHECKED);
  const fenced = await stored(FENCED);

  await stored(REFRESHED);
  instance.database.exec(
    "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, kept) select id, 'x', generation, 0, ?, 0, 'comment', 1, 0 from items where id = ?",
    REPLY,
    await stored(REPLIED),
  );

  const answers = await Promise.all([
    leased(now, deleting(LEASED, now, UNRECORDED_RUN)),
    leased(now, deleting(LEASED, now, UNRECORDED_RUN)),
  ]);

  const concurrent = {
    applied: answers.filter((answer) => answer !== null).length,
    states: await withdrawalStates(instance, [leasedItem]),
    holders: holders(),
  };

  const saved = await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });

  assert.equal(saved.status, 200);

  const finishScheduled = Promise.withResolvers<void>();
  const scheduled = await taking(now, finishScheduled.promise);

  await checkNow(core, now);

  const { manual } = await checkView(db, now);
  const checkNowSeen = {
    manual: [manual.state, manual.looked, manual.removed],
    states: await withdrawalStates(instance, [checked]),
    holders: holders(),
  };

  finishScheduled.resolve();
  await scheduled.done;

  const run = manualRun(instance);

  await taking(now, Promise.withResolvers<void>().promise);
  await leased(now + WINDOW_MS - 1, deleting(CRASHED, now, run.fence));

  const early = { states: await withdrawalStates(instance, [crashed]), holders: holders() };

  await leased(now + WINDOW_MS, deleting(CRASHED, now, run.fence));

  const expired = { states: await withdrawalStates(instance, [crashed]), holders: holders() };

  const outlived = now + 2 * WINDOW_MS;
  const finishFirst = Promise.withResolvers<void>();
  const finishSecond = Promise.withResolvers<void>();
  const first = await taking(outlived, finishFirst.promise);
  const second = await taking(outlived + WINDOW_MS, finishSecond.promise);

  finishFirst.resolve();
  await first.done;

  const afterFirst = holders();

  finishSecond.resolve();
  await second.done;

  const afterBoth = holders();

  const evictedThenApplied = async (at: number, results: Results) => {
    const before = run.counts();
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const evicted = leased(at, async (lease) => {
      entered.resolve();
      await gate.promise;

      return applying(results, at, run.fence)(lease);
    });

    await Promise.race([entered.promise, evicted]);

    const takenOver = leased(at + WINDOW_MS, (lease) => {
      gate.resolve();

      return applying(results, at, run.fence)(lease);
    }).finally(() => {
      gate.resolve();
    });
    const held = await Promise.all([evicted, takenOver]);
    const after = run.counts();

    return {
      answers: held.map((answer) => answer?.kind ?? null),
      counted: {
        removed: after.removed - before.removed,
        refreshed: after.refreshed - before.refreshed,
      },
    };
  };

  const fencedOut = {
    root: await evictedThenApplied(now + 5 * WINDOW_MS, [{ id: FENCED, action: "delete" }]),
    refresh: await evictedThenApplied(now + 20 * WINDOW_MS, [
      { id: REFRESHED, action: "rehydrate" },
    ]),
    reply: await evictedThenApplied(now + 30 * WINDOW_MS, [{ id: REPLY, action: "delete" }]),
    states: await withdrawalStates(instance, [fenced]),
    replies: instance.database.rowCount("thread_comments", "id = ?", REPLY),
    holders: holders(),
  };

  const began = now + 8 * WINDOW_MS;
  const finishOld = Promise.withResolvers<void>();
  const finishNew = Promise.withResolvers<void>();
  const old = await taking(began, finishOld.promise);

  await leased(began + WINDOW_MS + 1, () => Promise.resolve());

  const recent = await taking(began, finishNew.promise);

  finishOld.resolve();
  await old.done;

  const afterOld = holders();

  finishNew.resolve();
  await recent.done;

  const reused = { afterOld, afterBoth: holders() };

  const live = now + 12 * WINDOW_MS;
  const finishLive = Promise.withResolvers<void>();
  const holding = await taking(live, finishLive.promise);
  const steppedBack = await leased(live - 5 * WINDOW_MS, () => Promise.resolve("ran"));
  const backward = { answer: steppedBack, holders: holders() };

  finishLive.resolve();
  await holding.done;

  const racing = now + 60 * WINDOW_MS;
  const finishRace = Promise.withResolvers<void>();
  const contenders = await Promise.all([
    taking(racing, finishRace.promise),
    taking(racing + WINDOW_MS, finishRace.promise),
  ]);
  const contested = holders();

  finishRace.resolve();
  await Promise.all(contenders.map(({ done }) => done));

  const evicted = await evictedSeen(instance, leased, now);
  const lost = await lostSeen(t, instance, leased, now);

  const during: Array<ReadonlyArray<number>> = [];
  const failure = new Error("the work failed");
  await assert.rejects(
    leased(now + 4 * WINDOW_MS, () => {
      during.push(holders());

      return Promise.reject(failure);
    }),
    (thrown: Error) => thrown === failure,
  );

  const stamped = await stampedSeen(instance, leased, now);

  return {
    concurrent,
    checkNow: checkNowSeen,
    crashed: { early, expired },
    outlived: { afterFirst, afterBoth },
    fencedOut,
    reused,
    backward,
    contested,
    ...evicted,
    ...lost,
    ...stamped,
    failed: { during, after: holders() },
  };
}
