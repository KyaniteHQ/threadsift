import type { TestContext } from "node:test";

import { XApiSettingsViewSchema } from "../src/core/contract/x-api-contract.ts";
import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import { endedRun } from "../src/features/x/core/x-check-state.ts";
import type { Counts } from "../src/features/x/core/x-check-state.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { verifyJobStates } from "./x-intake-rows.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";
import type { withdrawalTopic } from "./x-withdraw-fixtures.ts";

export const valueOf = (statusId: string): XThreadValue => XThreadSchema.parse(authored(statusId));

export const withOneReply = (statusId: string): XThreadValue =>
  XThreadSchema.parse(thread([reply(1_000_000_000_000_000_031n, statusId)], { id: statusId }));

export const allJudged = (value: XThreadValue, verdicts: Judged = {}): Judged => ({
  ...Object.fromEntries([value.post, ...value.replies].map(({ id }) => [id, "verified"] as const)),
  ...startingJudged(value),
  ...verdicts,
});

export function stagedDailyCheck(instance: Instance) {
  const fence = { trigger: "schedule", run: "staged" } as const;
  const now = Date.now();

  instance.database.exec(
    "insert or replace into x_checks (id, trigger, run, state, job_id, job_name, started_at, touched_at) values (1, 'schedule', 'staged', 'running', 'staged-job', 'threadsift-staged', ?, ?)",
    now,
    now,
  );

  return {
    fence,
    shownAfterEnd: async (counts: Readonly<Counts>) => {
      await endedRun(instance.core.db, fence, Date.now(), { kind: "done", counts });

      const view = await instance.read("GET", "/api/settings/x-api", XApiSettingsViewSchema);

      return view.check.scheduled;
    },
  };
}

type Topic = Awaited<ReturnType<typeof withdrawalTopic>>;

function storedThread(
  instance: Instance,
  itemId: number,
  { generation, followUpId }: Readonly<{ generation: number; followUpId: string }>,
): number {
  instance.database.exec(
    "insert into threads (item_id, source, generation, follow_up_ids) values (?, 'x', ?, ?)",
    itemId,
    generation,
    JSON.stringify([followUpId]),
  );

  return itemId;
}

function followedXItem(instance: Instance, statusId: string, followUpId: string): number {
  return storedThread(instance, insertedXItem(instance, statusId), { generation: 1, followUpId });
}

const followUpKept = (instance: Instance, itemId: number, followUpId: string) =>
  instance.database.rowCount(
    "threads",
    "item_id = ? and follow_up_ids = ?",
    itemId,
    JSON.stringify([followUpId]),
  );

async function behindBatch<Answer>(
  t: TestContext,
  instance: Instance,
  competing: () => Promise<void> | void,
  withdraw: () => Promise<Answer>,
): Promise<Answer> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let competed = false;
  const held = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (!competed) {
      competed = true;
      await competing();
    }

    return batch(...args);
  });

  try {
    return await withdraw();
  } finally {
    held.mock.restore();
  }
}

export async function refilledPassage(
  t: TestContext,
  instance: Instance,
  withdrawIn: Topic["withdrawIn"],
) {
  const gone = "1000000000000000041";
  const replacement = "1000000000000000042";
  const check = stagedDailyCheck(instance);
  const itemId = followedXItem(instance, "1000000000000000040", gone);
  const drop = () => withdrawIn(check.fence)(gone);

  await behindBatch(
    t,
    instance,
    async () => {
      await drop();
      storedThread(instance, itemId, { generation: 2, followUpId: replacement });
    },
    drop,
  );

  const { removed, refreshed } = await check.shownAfterEnd({ looked: 1, edited: 0 });

  return [removed, refreshed, followUpKept(instance, itemId, replacement)];
}

export async function editedPassage(instance: Instance, checkedIn: Topic["checkedIn"]) {
  const root = "1000000000000000043";
  const gone = "1000000000000000044";
  const check = stagedDailyCheck(instance);
  const results = [
    { id: gone, action: "delete" },
    { id: root, action: "rehydrate" },
  ];

  followedXItem(instance, root, gone);

  const beforeStop = await checkedIn(check.fence, results);
  const afterStop = await checkedIn(check.fence, results);
  const [first, second] = [beforeStop, afterStop].map((answer) =>
    answer.kind === "applied" ? answer.edited : 0,
  );
  const { removed, refreshed } = await check.shownAfterEnd({ looked: 2, edited: second ?? 0 });

  return [first, second, removed, refreshed];
}

function storedReply(instance: Instance, itemId: number, replyId: string): void {
  instance.database.exec(
    "insert into thread_comments (item_id, source, generation, position, id, depth, kind, body, eligible, kept) values (?, 'x', 1, 0, ?, 0, 'comment', 'body', 1, 0)",
    itemId,
    replyId,
  );
}

export async function newerThread(
  t: TestContext,
  instance: Instance,
  checkedIn: Topic["checkedIn"],
  {
    base,
    scheduled = true,
    replied = false,
    edited = false,
    stillHeld = false,
  }: Readonly<{
    base: number;
    scheduled?: boolean;
    replied?: boolean;
    edited?: boolean;
    stillHeld?: boolean;
  }>,
) {
  const statusId = (offset: number) => `1000000000000000${String(base + offset).padStart(3, "0")}`;
  const [root, gone, later, ordinary] = [statusId(0), statusId(1), statusId(2), statusId(3)];
  const check = stagedDailyCheck(instance);
  const itemId = followedXItem(instance, root, gone);

  if (replied) storedReply(instance, itemId, ordinary);

  const results = [
    ...(replied ? [gone, ordinary] : [gone]).map((id) => ({ id, action: "delete" })),
    ...(edited ? [{ id: root, action: "rehydrate" }] : []),
  ];
  const answer = await behindBatch(
    t,
    instance,
    () => {
      instance.database.exec(
        "update threads set follow_up_ids = ? where item_id = ?",
        JSON.stringify(stillHeld ? [gone, later] : [later]),
        itemId,
      );
    },
    () => checkedIn(scheduled ? check.fence : null, results),
  );
  const applied = answer.kind === "applied" ? answer : { removed: -1, refreshed: -1, edited: -1 };
  const { removed, refreshed } = scheduled
    ? await check.shownAfterEnd({ looked: results.length, edited: applied.edited })
    : applied;

  return [
    removed,
    refreshed,
    instance.database.rowCount("threads", "item_id = ?", itemId),
    instance.database.rowCount("thread_comments", "item_id = ?", itemId),
    instance.database.rowCount("jobs", "item_id = ? and kind = 'fetch'", itemId),
  ];
}

export async function lateTick(instance: Instance, withdrawIn: Topic["withdrawIn"]) {
  const check = stagedDailyCheck(instance);

  await check.shownAfterEnd({ looked: 0, edited: 0 });

  const root = insertedXItem(instance, "1000000000000000045");
  const quoting = followedXItem(instance, "1000000000000000046", "1000000000000000047");
  const replied = insertedXItem(instance, "1000000000000000048");

  storedReply(instance, replied, "1000000000000000049");

  const apply = withdrawIn(check.fence);
  const answers = [
    await apply("1000000000000000045"),
    await apply("1000000000000000047"),
    await apply("1000000000000000049"),
  ];

  return [
    ...answers.map(({ kind }) => kind),
    instance.database.rowCount("items", "id = ? and x_note is not null", root),
    followUpKept(instance, quoting, "1000000000000000047"),
    instance.database.rowCount("thread_comments", "item_id = ?", replied),
  ];
}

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
