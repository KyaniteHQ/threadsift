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
import { xAddressOf } from "./x-intake-fixtures.ts";
import { verifyJobStates } from "./x-intake-rows.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";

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
    "insert into x_checks (id, trigger, run, state, job_id, job_name, started_at, touched_at) values (1, 'schedule', 'staged', 'running', 'staged-job', 'threadsift-staged', ?, ?)",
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
