import { vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import type { RunJobKind } from "../src/core/kernel/job-rows.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";

const AttemptLineSchema = z.object({
  event: z.literal("job-attempt-failed"),
  kind: z.string(),
  attempt: z.number(),
});

const JobRowSchema = z.object({
  state: z.string(),
  attempts: z.number(),
  next_attempt_at: z.number(),
  wait_reason: z.string().nullable(),
  stale_requeues: z.number(),
});

export function jobRow(instance: Instance, id: number) {
  const [row] = instance.database.rows(
    JobRowSchema,
    "select state, attempts, next_attempt_at, wait_reason, stale_requeues from jobs where id = ?",
    id,
  );

  if (row === undefined) throw new Error(`no job ${String(id)}`);

  return row;
}

export function requeued(instance: Instance, id: number, attempts?: number): void {
  instance.database.exec(
    "update jobs set state = 'queued', attempts = coalesce(?, attempts), next_attempt_at = 0, claim_expires = null where id = ?",
    attempts ?? null,
    id,
  );
}

function retryNow(instance: Instance, kind: RunJobKind): void {
  instance.database.exec(
    "update jobs set next_attempt_at = 0 where state = 'queued' and kind = ?",
    kind,
  );
  instance.core.jobs.wake();
}

export function untilRetried<Value, Done extends Value>(
  instance: Instance,
  kind: RunJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => value is Done,
  deadlineMs?: number,
): Promise<Done>;
export function untilRetried<Value>(
  instance: Instance,
  kind: RunJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs?: number,
): Promise<Value>;
export function untilRetried<Value>(
  instance: Instance,
  kind: RunJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs?: number,
): Promise<Value> {
  return until(
    `${what} after retries`,
    () => {
      retryNow(instance, kind);

      return read();
    },
    isDone,
    deadlineMs,
  );
}

export function loggedAttempts(t: TestContext, kind: string): () => ReadonlyArray<number> {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  return () =>
    logged.mock.calls.flatMap((args) => {
      const line = AttemptLineSchema.safeParse(JSON.parse(String(args[0])));

      return line.success && line.data.kind === kind ? [line.data.attempt] : [];
    });
}
