import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { xApiAnswers } from "../../../core/schema/schema.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";
import type { XApiAsked } from "./x-api-plan.ts";

const KEPT_BYTES_MAX = 1_500_000;

const WorstSchema = z.object({ posts: z.number(), users: z.number() }).readonly();

const AskedSchema: z.ZodType<XApiAsked> = z.discriminatedUnion("step", [
  z.object({ step: z.literal("root"), worst: WorstSchema }),
  z.object({ step: z.literal("quote"), worst: WorstSchema, postId: z.string() }),
  z.object({ step: z.literal("author"), worst: WorstSchema }),
  z.object({ step: z.literal("replies"), worst: WorstSchema, minLikes: z.number().nullable() }),
]);

export interface PaidCall {
  readonly job: JobClaim;
  readonly position: number;
  readonly asked: XApiAsked;
}

export type CallEnd =
  | { readonly kind: "answered"; readonly text: string }
  | { readonly kind: "unbilled" }
  | { readonly kind: "lost" };

export interface KeptCall {
  readonly asked: XApiAsked;
  readonly text: string | null;
}

export async function keptCalls(db: Database, jobId: number): Promise<ReadonlyArray<KeptCall>> {
  const rows = await db
    .select({ request: xApiAnswers.request, answer: xApiAnswers.answer })
    .from(xApiAnswers)
    .where(eq(xApiAnswers.jobId, jobId))
    .orderBy(asc(xApiAnswers.position));

  return rows.map(({ request, answer }) => ({
    asked: AskedSchema.parse(JSON.parse(request)),
    text: answer,
  }));
}

export function callOpened(db: Database, { job, position, asked }: Readonly<PaidCall>) {
  return db.insert(xApiAnswers).values({
    jobId: job.id,
    position,
    request: JSON.stringify(AskedSchema.parse(asked)),
  });
}

export function callEnded(
  db: Database,
  { job, position }: Readonly<PaidCall>,
  end: Readonly<CallEnd>,
): JobWrites {
  const row = and(eq(xApiAnswers.jobId, job.id), eq(xApiAnswers.position, position));

  switch (end.kind) {
    case "answered": {
      const { length: bytes } = new TextEncoder().encode(end.text);

      if (bytes > KEPT_BYTES_MAX) {
        report("x-api-answer-not-kept", { jobId: job.id, bytes });

        return [];
      }

      return [evenIfOvertaken(db.update(xApiAnswers).set({ answer: end.text }).where(row))];
    }
    case "unbilled":
      return [evenIfOvertaken(db.delete(xApiAnswers).where(row))];
    case "lost":
      return [];
    default:
      return end satisfies never;
  }
}
