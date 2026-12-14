import { AsyncLocalStorage } from "node:async_hooks";
import type { TestContext } from "node:test";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { commentCount, verifyJobStates } from "./x-intake-rows.ts";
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

type Withdraw = (...statusIds: ReadonlyArray<string>) => Promise<Applied>;

interface Stored {
  readonly quote?: string;
  readonly followUp?: string;
  readonly replies?: ReadonlyArray<{ readonly id: string; readonly kept: boolean }>;
}

function storedXItem(
  instance: Instance,
  statusId: string,
  { quote, followUp, replies = [] }: Stored,
): number {
  const itemId = insertedXItem(instance, statusId);

  instance.database.exec(
    "insert into threads (item_id, source, generation, follow_up_ids, x_attribution) values (?, 'x', 0, ?, ?)",
    itemId,
    JSON.stringify(followUp === undefined ? [] : [followUp]),
    JSON.stringify([{ quotes: quote === undefined ? [] : [{ id: quote }] }]),
  );
  replies.forEach(({ id, kept }, position) => {
    instance.database.exec(
      "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, kept) values (?, 'x', 0, ?, ?, 0, 'comment', 1, ?)",
      itemId,
      position,
      id,
      Number(kept),
    );
  });

  return itemId;
}

interface Overtaking {
  answer?: Promise<Applied>;
}

async function overtaken(
  t: TestContext,
  instance: Instance,
  withdraw: () => Promise<Applied>,
  overtaking: () => Promise<Applied>,
) {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const first = new AsyncLocalStorage<true>();
  const between: Overtaking = {};
  const writing = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (first.getStore() === true) {
      between.answer ??= first.exit(overtaking);
      await between.answer;
    }

    return batch(...args);
  });

  try {
    return { overtaken: await first.run(true, withdraw), overtaking: await between.answer };
  } finally {
    writing.mock.restore();
  }
}

export async function overlappingWithdrawals(
  t: TestContext,
  instance: Instance,
  withdraw: Withdraw,
) {
  const generationOf = (itemId: number) =>
    instance.database.count("select generation as n from items where id = ?", itemId);
  const raced = (ids: ReadonlyArray<string>, others: ReadonlyArray<string> = ids) =>
    overtaken(
      t,
      instance,
      () => withdraw(...ids),
      () => withdraw(...others),
    );
  const withdrawnOnce = async (statusId: string, stored: Stored, gone: string) => {
    const itemId = storedXItem(instance, statusId, stored);

    return { ...(await raced([gone])), generation: generationOf(itemId) };
  };

  const root = await withdrawnOnce("1000000000000000015", {}, "1000000000000000015");
  const quote = await withdrawnOnce(
    "1000000000000000016",
    { quote: "1000000000000000017" },
    "1000000000000000017",
  );
  const followUp = await withdrawnOnce(
    "1000000000000000018",
    { followUp: "1000000000000000019" },
    "1000000000000000019",
  );
  const keptReply = await withdrawnOnce(
    "1000000000000000020",
    { replies: [{ id: "1000000000000000021", kept: true }] },
    "1000000000000000021",
  );
  const [first, later] = ["1000000000000000023", "1000000000000000024"];
  const replied = storedXItem(instance, "1000000000000000022", {
    replies: [
      { id: first, kept: false },
      { id: later, kept: false },
    ],
  });
  const unkeptReplies = {
    ...(await raced([first, later], [first])),
    replies: commentCount(instance, replied),
  };

  return { root, quote, followUp, keptReply, unkeptReplies };
}
