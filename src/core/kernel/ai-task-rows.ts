import { and, asc, eq, inArray, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { AiConnection, AiRefusal } from "../contract/ai-contract.ts";
import type { Provider } from "../contract/provider-families.ts";
import {
  ANSWERED,
  ENDED_TEXT,
  LEFTOVER_TEXT,
  OPEN,
  REPORTED,
  RUNNING,
  TEXT_DROPPED,
  UNANSWERED,
  mayComplete,
  mayExpire,
  mayFail,
} from "./ai-task-state.ts";
import type { GROK_BOT_EXECUTOR } from "./ai-task-state.ts";
import type { Database } from "./database.ts";
import { bestEffort } from "./failure-log.ts";
import { holdsNoRow } from "./guards.ts";
import { admittedTask, refundCall, spendCall } from "./job-single-call.ts";
import type { Admission } from "./job-single-call.ts";
import { heldBatch } from "./restore-hold.ts";
import { aiTasks, digests, items } from "./schema.ts";

export type TaskPurpose =
  | { readonly purpose: "work" | "verify"; readonly release: null }
  | { readonly purpose: "release-wake"; readonly release: number };

export const WORK = { purpose: "work", release: null } as const satisfies TaskPurpose;

export const VERIFICATION = { purpose: "verify", release: null } as const satisfies TaskPurpose;

type TextHolder =
  | { readonly executor: typeof GROK_BOT_EXECUTOR; readonly inputs: string }
  | ({ readonly executor: AiConnection["kind"] } & typeof TEXT_DROPPED);

type NewTask = TaskPurpose &
  TextHolder & {
    readonly kind: string;
    readonly inputRevision: number;
    readonly attempts: number;
    readonly deadline: number;
    readonly provider: Provider | null;
    readonly model: string | null;
    readonly itemId: number | null;
    readonly jobId: number | null;
    readonly callbackHash: string | null;
    readonly context: string | null;
  };

export async function insertTask(
  db: Database,
  task: Readonly<NewTask>,
  condition: Readonly<SQLWrapper>,
  admission: Admission | null = null,
) {
  const insert = db
    .insert(aiTasks)
    .values({ ...task, state: "running" })
    .returning({ id: aiTasks.id });
  try {
    const written =
      admission === null
        ? await heldBatch(db, [insert] as const, condition)
        : await heldBatch(db, [insert, spendCall(db, admission.job)] as const, condition);
    return written?.[0][0] ?? null;
  } catch (error) {
    if (admission !== null) {
      await bestEffort(
        { event: "ai-admission-recovery-failed", fields: { jobId: admission.job.id } },
        () => recoverCall(db, admission, { reason: "unreachable", status: null }),
      );
    }
    throw error;
  }
}

interface CompletedTask<Result> {
  readonly taskId: number;
  readonly result: Result;
}

export function completedAiTask<Result>(db: Database, task: Readonly<CompletedTask<Result>>) {
  return db
    .update(aiTasks)
    .set({
      ...ENDED_TEXT,
      state: "done",
      result: JSON.stringify(task.result),
      refusal: null,
      status: null,
    })
    .where(and(eq(aiTasks.id, task.taskId), RUNNING, mayComplete()));
}

type Failure = Readonly<{ reason: AiRefusal | "stale" | "lease-lost"; status: number | null }>;

function failingAiTask(db: Database, failure: Failure) {
  return db.update(aiTasks).set({
    ...ENDED_TEXT,
    state: "failed",
    result: null,
    refusal: sql`case when ${REPORTED} then ${aiTasks.refusal} else ${failure.reason} end`,
    status: failure.status,
  });
}

export async function recoverCall(db: Database, admission: Admission, failure: Failure) {
  const recover = () =>
    heldBatch(db, [
      failingAiTask(db, failure).where(and(admittedTask(admission), RUNNING)),
      refundCall(db, admission),
    ]);
  try {
    await recover();
  } catch {
    await recover();
  }
}

export function failedAiTask(
  db: Database,
  taskId: number,
  failure: Failure,
  claim?: Readonly<SQLWrapper>,
) {
  return failingAiTask(db, failure).where(
    and(eq(aiTasks.id, taskId), RUNNING, mayFail(failure.reason), claim && sql`${claim}`),
  );
}

export function givenUpTasks(db: Database, tasks: Readonly<SQLWrapper>) {
  const withoutAnswer = or(and(RUNNING, mayFail("timeout")), REPORTED);

  return [
    failingAiTask(db, { reason: "timeout", status: null }).where(and(sql`${tasks}`, withoutAnswer)),
    failingAiTask(db, { reason: "stale", status: null }).where(
      and(sql`${tasks}`, RUNNING, ANSWERED),
    ),
  ] as const;
}

export function supersededTasks(db: Database, tasks: Readonly<SQLWrapper>) {
  return failingAiTask(db, { reason: "stale", status: null }).where(and(sql`${tasks}`, OPEN));
}

export function expireAiTasks(db: Database, now: number) {
  return failingAiTask(db, { reason: "timeout", status: null }).where(and(OPEN, mayExpire(now)));
}

export function leftoverTextsCleared(db: Database, limit: number) {
  const leftover = db
    .select({ id: aiTasks.id })
    .from(aiTasks)
    .where(LEFTOVER_TEXT)
    .orderBy(asc(aiTasks.id))
    .limit(limit);

  return db.update(aiTasks).set(TEXT_DROPPED).where(inArray(aiTasks.id, leftover));
}

export function deletedUndigestedTasks(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .delete(aiTasks)
    .where(and(sql`${scope}`, holdsNoRow(db, digests, eq(digests.taskId, aiTasks.id))));
}

type TextColumn = typeof aiTasks.inputs | typeof aiTasks.context;

function sentEntries(column: TextColumn, itemId: number): SQL {
  return sql`json_tree(${column}) as sent where sent.key = 'id' and sent.atom = ${itemId} and json_type(${column}, sent.path || '.summary') is not null`;
}

function holdsEntry(column: TextColumn, entries: SQL): SQL {
  return sql`case when json_valid(${column}) then exists (select 1 from ${entries}) else 0 end`;
}

export function sentTextCleared(db: Database, itemId: number) {
  const sent = sentEntries(aiTasks.inputs, itemId);
  const kept = sentEntries(aiTasks.context, itemId);

  return [
    db
      .update(aiTasks)
      .set({
        inputs: sql`(select json_replace(${aiTasks.inputs}, sent.path, json_object('id', sent.atom)) from ${sent})`,
      })
      .where(holdsEntry(aiTasks.inputs, sent)),
    db
      .update(aiTasks)
      .set({
        context: sql`(select json_remove(${aiTasks.context}, sent.path || '.title', sent.path || '.summary') from ${kept})`,
      })
      .where(holdsEntry(aiTasks.context, kept)),
  ] as const;
}

export function sentRepliesCleared(db: Database, itemId: number, replyIds: ReadonlyArray<string>) {
  const digested = db
    .select({ id: digests.taskId })
    .from(digests)
    .where(eq(digests.itemId, itemId));
  const generation = db
    .select({ generation: items.generation })
    .from(items)
    .where(eq(items.id, itemId));
  const sent = sql`exists (select 1 from json_each(${JSON.stringify(replyIds)}) as gone where instr(${aiTasks.inputs}, '"id":' || json_quote(gone.value)) > 0)`;
  const stillUsable = sql`(${UNANSWERED} and ${aiTasks.inputRevision} = ${generation} and not ${sent})`;

  return db
    .update(aiTasks)
    .set(TEXT_DROPPED)
    .where(
      and(
        eq(aiTasks.kind, "digest"),
        or(eq(aiTasks.itemId, itemId), inArray(aiTasks.id, digested)),
        not(stillUsable),
      ),
    );
}
