import { and, eq, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { AiRefusal } from "../contract/ai-contract.ts";
import { MERGE_KINDS, WEEKLY_TASK } from "../contract/proposal-contract.ts";
import { DAY_MS } from "../contract/time-units.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { aiTasks, digests } from "../schema/schema.ts";
import {
  ANSWERED,
  GROK_BOT_EXECUTOR,
  NOT_SENT,
  OPEN,
  REPORTED,
  RUNNING,
  TEXT_DROPPED,
  UNANSWERED,
  UNSENT,
  resendDue,
} from "./ai-task-state.ts";
import type { AiTaskRow } from "./ai-task-state.ts";

type State = AiTaskRow["state"];

const COMPLETABLE = sql`${RUNNING} and (${aiTasks.executor} <> ${GROK_BOT_EXECUTOR} or ${ANSWERED})`;

const MOVES = {
  answer: { from: UNANSWERED, to: "running" },
  answerWithoutJob: { from: UNANSWERED, to: "done" },
  report: { from: UNANSWERED, to: "reported" },
  reportWithoutJob: { from: UNANSWERED, to: "failed" },
  charge: { from: REPORTED, to: "failed" },
  complete: { from: COMPLETABLE, to: "done" },
  refuse: { from: UNANSWERED, to: "failed" },
  discard: { from: RUNNING, to: "failed" },
  giveUp: { from: sql`((${UNANSWERED}) or ${REPORTED})`, to: "failed" },
  giveUpAnswered: { from: sql`${RUNNING} and ${ANSWERED}`, to: "failed" },
  supersede: { from: OPEN, to: "failed" },
  expire: { from: OPEN, to: "failed" },
  timeOut: { from: UNANSWERED, to: "failed" },
  abandon: { from: RUNNING, to: "failed" },
} as const satisfies Readonly<Record<string, { readonly from: SQL; readonly to: State }>>;

type Move = keyof typeof MOVES;

const ENDS: ReadonlySet<State> = new Set(["done", "failed"]);

const NAME_LIST_TASKS: ReadonlyArray<string> = MERGE_KINDS.map((kind) => WEEKLY_TASK[kind]);

const ENDED_TEXT = {
  ...TEXT_DROPPED,
  context: sql`case when ${inArray(aiTasks.kind, NAME_LIST_TASKS)} then null else ${aiTasks.context} end`,
} as const;

const ABANDONED_AFTER_MS = DAY_MS;

const ABANDONED_REFUSAL = "abandoned";

const BOT_ERROR: AiRefusal = "bot-error";

type Columns = typeof aiTasks.$inferInsert;

type Setting = Readonly<{
  [Column in "result" | "refusal" | "status" | "sentAt" | "answeredAt"]?: Columns[Column] | SQL;
}>;

type Failure = Readonly<{ reason: AiRefusal | "stale" | "lease-lost"; status: number | null }>;

const TIMED_OUT: Failure = { reason: "timeout", status: null };

const STALE: Failure = { reason: "stale", status: null };

const ENDS_AN_ANSWERED_TASK = new Set<Failure["reason"]>(["stale", "no-json"]);

function movable(move: Move, scope: Readonly<SQLWrapper>): SQL {
  return sql`(${scope}) and ${MOVES[move].from}`;
}

function moved(db: Database, move: Move, scope: Readonly<SQLWrapper>, set: Setting = {}) {
  const { to } = MOVES[move];

  return db
    .update(aiTasks)
    .set({ ...(ENDS.has(to) ? ENDED_TEXT : TEXT_DROPPED), ...set, state: to })
    .where(movable(move, scope));
}

function failed(db: Database, move: Move, scope: Readonly<SQLWrapper>, failure: Failure) {
  return moved(db, move, scope, {
    result: null,
    refusal: sql`case when ${REPORTED} then ${aiTasks.refusal} else ${failure.reason} end`,
    status: failure.status,
  });
}

type NewTask = Omit<Columns, "id" | "state">;

export function openedAiTask(db: Database, task: Readonly<NewTask>) {
  return db
    .insert(aiTasks)
    .values({ ...task, state: "running" })
    .returning({ id: aiTasks.id });
}

export function sentAiTask(db: Database, taskId: number, now: number, claim?: SQL) {
  return db
    .update(aiTasks)
    .set({ sentAt: now })
    .where(and(eq(aiTasks.id, taskId), RUNNING, NOT_SENT, claim));
}

export function credentialRenewed(db: Database, taskId: number, callbackHash: string, claim?: SQL) {
  return db
    .update(aiTasks)
    .set({ callbackHash, answerRefusals: 0 })
    .where(and(eq(aiTasks.id, taskId), UNSENT, claim))
    .returning({ id: aiTasks.id });
}

type Answered = Readonly<Pick<AiTaskRow, "id" | "jobId">>;

export function answeredAiTask(db: Database, task: Answered, now: number, result?: string) {
  return moved(
    db,
    task.jobId === null ? "answerWithoutJob" : "answer",
    eq(aiTasks.id, task.id),
    result === undefined ? { answeredAt: now } : { answeredAt: now, result },
  );
}

export function reportedAiTask(db: Database, task: Answered, now: number) {
  return moved(db, task.jobId === null ? "reportWithoutJob" : "report", eq(aiTasks.id, task.id), {
    result: null,
    refusal: BOT_ERROR,
    sentAt: sql`coalesce(${aiTasks.sentAt}, ${now})`,
  });
}

export function chargedAiTask(db: Database, taskId: number) {
  return moved(db, "charge", eq(aiTasks.id, taskId));
}

export function timedOutAiTask(db: Database, taskId: number, now: number) {
  const scope = sql`${eq(aiTasks.id, taskId)} and ${lte(aiTasks.deadline, now)}`;

  return {
    holds: sql`exists (select 1 from ${aiTasks} where ${movable("timeOut", scope)})`,
    write: failed(db, "timeOut", scope, TIMED_OUT),
  };
}

export function abandonedBotTasks(db: Database, keeping?: string) {
  const bot = sql`${aiTasks.executor} = ${GROK_BOT_EXECUTOR}`;
  const scope =
    keeping === undefined
      ? bot
      : sql`${bot} and ${ne(aiTasks.kind, keeping)} and ${ne(aiTasks.purpose, "release-wake")}`;

  return moved(db, "abandon", scope, { result: null, refusal: ABANDONED_REFUSAL, status: null });
}

export function answerRefused(db: Database, taskId: number) {
  return db
    .update(aiTasks)
    .set({ answerRefusals: sql`${aiTasks.answerRefusals} + 1` })
    .where(and(eq(aiTasks.id, taskId), UNANSWERED));
}

export function answerRefusedForResend(
  db: Database,
  taskId: number,
  live: Readonly<SQLWrapper>,
  now: number,
) {
  const refused = sql`${aiTasks.answerRefusals} + 1`;

  return db
    .update(aiTasks)
    .set({
      answerRefusals: refused,
      deadline: sql`case when ${resendDue(refused)} then ${now} else ${aiTasks.deadline} end`,
    })
    .where(sql`${eq(aiTasks.id, taskId)} and ${live}`)
    .returning({
      refusals: aiTasks.answerRefusals,
      resend: resendDue(aiTasks.answerRefusals).mapWith(Boolean),
    });
}

interface CompletedTask<Result> {
  readonly taskId: number;
  readonly result: Result;
}

export function completedAiTask<Result>(db: Database, task: Readonly<CompletedTask<Result>>) {
  return moved(db, "complete", eq(aiTasks.id, task.taskId), {
    result: JSON.stringify(task.result),
    refusal: null,
    status: null,
  });
}

export function answeredAndCompletedAiTask(
  db: Database,
  task: Answered,
  result: unknown,
  now: number,
) {
  return [answeredAiTask(db, task, now), completedAiTask(db, { taskId: task.id, result })] as const;
}

export function failedAiTask(
  db: Database,
  taskId: number,
  failure: Failure,
  claim?: Readonly<SQLWrapper>,
) {
  const scope = eq(aiTasks.id, taskId);

  return failed(
    db,
    ENDS_AN_ANSWERED_TASK.has(failure.reason) ? "discard" : "refuse",
    claim === undefined ? scope : sql`${scope} and ${claim}`,
    failure,
  );
}

export function givenUpTasks(db: Database, tasks: Readonly<SQLWrapper>) {
  return [
    failed(db, "giveUp", tasks, TIMED_OUT),
    failed(db, "giveUpAnswered", tasks, STALE),
  ] as const;
}

export function supersededTasks(db: Database, tasks: Readonly<SQLWrapper>) {
  return failed(db, "supersede", tasks, STALE);
}

export function expireAiTasks(db: Database, now: number) {
  const due = or(
    and(
      lt(aiTasks.deadline, now),
      isNull(aiTasks.answeredAt),
      or(isNull(aiTasks.jobId), ne(aiTasks.executor, GROK_BOT_EXECUTOR)),
    ),
    lt(aiTasks.deadline, now - ABANDONED_AFTER_MS),
  );

  return failed(db, "expire", sql`${due}`, TIMED_OUT);
}

export function deletedUndigestedTasks(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .delete(aiTasks)
    .where(and(sql`${scope}`, holdsNoRow(db, digests, eq(digests.taskId, aiTasks.id))));
}
