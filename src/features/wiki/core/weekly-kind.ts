import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { z } from "zod";

import type { AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedOutcome } from "../../../core/kernel/guarded-outcome.ts";
import { settled } from "../../../core/kernel/job-outcome.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import type { AiJob } from "../../ai/core/ai-kind-types.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";

interface WeeklyRead<Sent> {
  readonly input: string;
  readonly inputRevision: number;
  readonly sent: Sent;
}

export interface WeeklyRun<Sent, Result> {
  readonly kind: string;
  readonly sent: z.ZodType<Sent>;
  readonly label: string;
  readonly event: string;
  readonly maxOutputTokens: number;
  readonly read: (db: Database, job: AiJob) => Promise<WeeklyRead<Sent> | null>;
  readonly task: (sent: Sent) => AiTaskDefinition<Result>;
  readonly current?: ((sent: Sent) => SQL) | undefined;
  readonly holds?: ((sent: Sent) => SQL) | undefined;
  readonly stored: (db: Database, done: Readonly<{ sent: Sent; result: Result }>) => JobWrites;
  readonly recorded?: (done: Readonly<{ sent: Sent; result: Result }>) => Result;
}

export function storedField<Value = unknown>(path: string): SQL<Value> {
  return sql<Value>`json_extract(stored.value, ${`$.${path}`})`;
}

export function weeklyKind<Sent, Result>(run: Readonly<WeeklyRun<Sent, Result>>) {
  return defineAiKind({
    kind: run.kind,
    context: run.sent,
    label: run.label,
    task: run.task,
    current: run.current ?? (() => sql`1`),
    holds: run.holds,
    prepare: async ({ db }, job: AiJob) => {
      const read = await run.read(db, job);

      if (read === null) return settled(guardedOutcome(db, sql`1`));

      return {
        kind: "ask",
        context: read.sent,
        input: read.input,
        inputRevision: read.inputRevision,
        maxOutputTokens: run.maxOutputTokens,
      };
    },
    refused: () => ({ event: run.event }),
    publish: (db, { context, result }) => ({
      writes: run.stored(db, { sent: context, result }),
      result: run.recorded?.({ sent: context, result }),
    }),
  });
}
