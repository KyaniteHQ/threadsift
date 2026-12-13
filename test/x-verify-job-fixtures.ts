import type { TestContext } from "node:test";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import { WITHDRAWALS_PER_INVOCATION } from "../src/features/x/core/x-check-budget.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { checkNowRuns, plannedLookups, splitLookup, supersededPlans } from "./x-intake-bodies.ts";
import {
  dailyIds,
  deleted,
  quotingItem,
  repliedItem,
  textItem,
  textItems,
  xAddressOf,
} from "./x-intake-fixtures.ts";
import type { Results } from "./x-intake-fixtures.ts";
import {
  dailyCheckCounts,
  startedDailyCheck,
  steppedDailyCheck,
  steppedScheduled,
  storedXPostIds,
  verifyJobStates,
} from "./x-intake-rows.ts";
import type {
  CheckRow,
  DailyCheckCounts,
  DailyStep,
  countedDatabaseCalls,
} from "./x-intake-rows.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";
export const valueOf = (statusId: string): XThreadValue => XThreadSchema.parse(authored(statusId));

export const withOneReply = (statusId: string): XThreadValue =>
  XThreadSchema.parse(thread([reply(1_000_000_000_000_000_031n, statusId)], { id: statusId }));

export const allJudged = (value: XThreadValue, verdicts: Judged = {}): Judged => ({
  ...Object.fromEntries([value.post, ...value.replies].map(({ id }) => [id, "verified"] as const)),
  ...startingJudged(value),
  ...verdicts,
});

export async function storedForVerification(
  instance: Instance,
  itemId: number,
  statusId: string,
  value: XThreadValue,
  {
    judged,
    digest = null,
    waiting = false,
  }: Readonly<{
    judged: Judged;
    digest?: string | null;
    waiting?: boolean;
  }>,
): Promise<void> {
  const { db } = instance.core;

  await db.batch([
    ...queuedVerification(db, {
      itemId,
      address: xAddressOf(statusId),
      thread: value,
      digest,
    }),
    savedProgress(db, itemId, 0, judged, value),
  ]);

  if (waiting) return;

  await enqueueItemJobs(instance.core, itemId);
  await until(
    `every x_verify job of Item ${String(itemId)} is done`,
    () => verifyJobStates(instance, itemId),
    (found) => found.length > 0 && found.every(({ state }) => state === "done"),
  );
}

type Counted = Awaited<ReturnType<typeof countedDatabaseCalls>>;

async function steppedUntilEnd(
  instance: Instance,
  counted: Counted,
  results: Results,
  steps: ReadonlyArray<DailyStep>,
): Promise<ReadonlyArray<DailyCheckCounts & { readonly calls: number }>> {
  const [step = {}, ...rest] = steps;
  const { value, calls } = await counted(() => steppedDailyCheck(instance, results, step));

  if (!value) return [];

  const counts = { calls, ...dailyCheckCounts(instance) };

  return [counts, ...(await steppedUntilEnd(instance, counted, results, rest))];
}

export async function interruptedDailyCheck(t: TestContext, instance: Instance, counted: Counted) {
  const roots = dailyIds(WITHDRAWALS_PER_INVOCATION + 1);
  const [quoting = "", quoted = "", replying = "", answer = "", edited = ""] = dailyIds(5);

  textItems(instance, [...roots, edited]);
  quotingItem(instance, quoting, [quoted]);
  repliedItem(instance, replying, answer);

  const fixture = [...roots, quoting, quoted, replying, answer, edited];
  const stored = new Set(await storedXPostIds(instance));
  const results = [...deleted([...roots, quoted, answer]), { id: edited, action: "rehydrate" }];

  startedDailyCheck(instance, fixture.length);

  return {
    ids: fixture.length,
    selected: fixture.filter((id) => stored.has(id)).length,
    invocations: await steppedUntilEnd(instance, counted, results, [
      {},
      { holdAfter: { t, removed: WITHDRAWALS_PER_INVOCATION + 1 } },
    ]),
  };
}

export async function overlappingDailyCheck(instance: Instance) {
  const roots = dailyIds(3);

  textItems(instance, roots);
  startedDailyCheck(instance, roots.length);

  const owned = await Promise.all([
    steppedDailyCheck(instance, deleted(roots)),
    steppedDailyCheck(instance, deleted(roots)),
  ]);

  return { ids: roots.length, owned: owned.filter(Boolean).length, ...dailyCheckCounts(instance) };
}

export async function boundedRefreshes(instance: Instance, counted: Counted) {
  const edited = dailyIds(45);

  textItems(instance, edited);
  startedDailyCheck(instance, edited.length);

  const results = edited.map((id) => ({ id, action: "rehydrate" }));
  const steps = await steppedUntilEnd(instance, counted, results, [
    { queries: 9 },
    { queries: 9 },
    { queries: 9 },
  ]);

  return { ids: edited.length, steps };
}

export async function cappedCleanup(instance: Instance) {
  const [root = ""] = dailyIds(1);
  const keys = [1, 2, 3].map(() => {
    instance.database.exec(
      "insert into exports (state, failure, created_at, updated_at) values ('failed', 'x-post-removed', 1, 1)",
    );

    return `exports/${String(instance.database.count("select max(id) as n from exports"))}/part-1-1`;
  });

  await Promise.all(keys.map((key) => instance.core.files.put(key, new TextEncoder().encode(key))));
  textItem(instance, root);
  startedDailyCheck(instance, 1);
  await steppedDailyCheck(instance, deleted([root]), { queries: 12 });

  const { keys: left } = await instance.core.files.list("exports/", null, keys.length);

  return { exports: keys.length, left: left.length };
}

export async function staleTakeover(instance: Instance) {
  const edited = dailyIds(20);
  const [root = ""] = dailyIds(1);
  const results = [...edited.map((id) => ({ id, action: "rehydrate" })), ...deleted([root])];
  let read: CheckRow | undefined;

  textItems(instance, [...edited, root]);
  startedDailyCheck(instance, edited.length + 1);
  await steppedDailyCheck(instance, results, {
    queries: 12,
    onTaken: (row) => {
      read = row;
    },
  });

  const taken = await steppedDailyCheck(instance, results, { read });

  return { taken, ...dailyCheckCounts(instance) };
}

const LATE_MS = 41 * 3_600_000;

async function steppedLate(instance: Instance, looked: number, completed = false): Promise<string> {
  textItem(instance, dailyIds(1).at(0) ?? "");
  startedDailyCheck(instance, 1);
  instance.database.exec(
    "update x_checks set started_at = ?, looked = ?, completed_job = ? where id = 1",
    Date.now() - LATE_MS,
    looked,
    completed ? "job" : null,
  );
  await steppedScheduled(instance);

  return dailyCheckCounts(instance).state;
}

export async function lateRuns(instance: Instance) {
  const tokens = "select count(*) as n from x_api_settings where sealed_token is not null";

  if (instance.database.count(tokens) > 0) throw new Error("an X token is saved");

  return {
    applying: await steppedLate(instance, 1),
    completed: await steppedLate(instance, 0, true),
    waiting: await steppedLate(instance, 0),
  };
}

export async function checkNowCases(instance: Instance, counted: Counted) {
  return {
    split: await splitLookup(instance),
    ...(await checkNowRuns(instance)),
    superseded: await supersededPlans(instance),
    lookups: await plannedLookups(instance, counted),
  };
}
