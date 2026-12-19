import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { verifyJobStates } from "./x-intake-rows.ts";
import { SECOND_FACT, authored, reply, thread } from "./x-thread-fixtures.ts";

export const valueOf = (statusId: string): XThreadValue => XThreadSchema.parse(authored(statusId));

export const withOneReply = (statusId: string): XThreadValue =>
  XThreadSchema.parse(thread([reply(1_000_000_000_000_000_031n, statusId)], { id: statusId }));

export function threadBy(statusId: string, author: string) {
  const question = 1_000_000_000_000_000_021n;

  return thread(
    [
      reply(question, statusId, { author: "bob" }),
      reply(1_000_000_000_000_000_022n, question, { author, text: SECOND_FACT }),
      reply(1_000_000_000_000_000_023n, statusId, { author: "carol" }),
    ],
    { id: statusId, author },
  );
}

export function readTwice(statusId: string) {
  const first = BigInt(statusId) + 1n;
  const second = reply(first + 1n, first, { author: "someone", text: SECOND_FACT });

  return {
    withoutParent: thread([second], { id: statusId }),
    whole: thread([reply(first, statusId, { author: "someone" }), second], { id: statusId }),
  };
}

export const QUOTED_WORDS = "The quoted words, which X withdrew.";

export function quoting(statusId: string, quoted: string) {
  const read = thread([], { id: statusId });
  const pasted = {
    ...read,
    post: {
      ...read.post,
      quoted: [{ id: quoted, author: "carol", text: QUOTED_WORDS, postedAt: null }],
    },
  };

  return { content: JSON.stringify(pasted), value: XThreadSchema.parse(pasted) };
}

export const allJudged = (value: XThreadValue, verdicts: Judged = {}): Judged => ({
  ...Object.fromEntries(
    [value.post, ...value.replies, ...value.post.quoted].map(({ id }) => [id, "verified"] as const),
  ),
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

  if (!waiting) await verificationEnded(instance, itemId);
}

export async function verificationEnded(instance: Instance, itemId: number): Promise<void> {
  await enqueueItemJobs(instance.core, itemId);
  await until(
    `every x_verify job of Item ${String(itemId)} is done`,
    () => verifyJobStates(instance, itemId),
    (found) => found.length > 0 && found.every(({ state }) => state === "done"),
  );
}
