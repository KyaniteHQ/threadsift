import type { TestContext } from "node:test";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import {
  beforeFirstBatch,
  heldAfterFirstFetch,
  stagedEdits,
  verifyJobStates,
} from "./x-intake-rows.ts";
import type { countedDatabaseCalls } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { QUOTE_ID, authored, reply, thread, withQuote } from "./x-thread-fixtures.ts";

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

const LATE_QUOTER = "1000000000000000900";

const EDITED = Array.from({ length: 21 }, (_, index) => String(BigInt(QUOTE_ID) + BigInt(index)));

export async function editedAcrossTicks(
  t: TestContext,
  instance: Instance,
  counted: Awaited<ReturnType<typeof countedDatabaseCalls>>,
) {
  const edits = stagedEdits(instance, LATE_QUOTER, EDITED);
  const { saved } = xClient(instance);
  const url = xAddressOf(LATE_QUOTER);
  const stopped = {
    answer: await heldAfterFirstFetch(t, instance, edits.fetches, edits.refresh),
    fetches: edits.fetches(),
  };

  edits.finishFetches();
  await saved({ url });
  await saved({ url, content: JSON.stringify(withQuote(thread([], { id: LATE_QUOTER }))) });
  const resumed = { ...(await counted(edits.refresh)), fetches: edits.fetches() };

  edits.newRun();
  const beforeOverlap = edits.fetches();
  const overtaken = {
    answer: await beforeFirstBatch(
      t,
      instance,
      async () => {
        await edits.refresh();
        edits.finishFetches();
      },
      edits.refresh,
    ),
    opened: edits.fetches() - beforeOverlap,
  };

  edits.newRun();
  let replacement = 0;
  const replaced = {
    answer: await beforeFirstBatch(
      t,
      instance,
      async () => {
        replacement = await edits.replace(EDITED[1] ?? "");
      },
      edits.refresh,
    ),
    fetches: edits.fetchesOf([replacement]),
  };

  edits.newRun();
  const beforeEnd = edits.fetches();
  const ended = {
    answer: await beforeFirstBatch(t, instance, edits.endRun, edits.refresh),
    opened: edits.fetches() - beforeEnd,
  };

  return { stopped, resumed, overtaken, replaced, ended };
}
