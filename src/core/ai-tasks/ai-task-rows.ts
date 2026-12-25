import { and, asc, eq, inArray, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { AiRefusal } from "../contract/ai-contract.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { aiTasks, digests, items } from "../schema/schema.ts";
import {
  TEXT_DROPPED,
  ENDED_TEXT,
  RUNNING,
  REPORTED,
  OPEN,
  ANSWERED,
  UNANSWERED,
  LEFTOVER_TEXT,
  mayFail,
  mayExpire,
} from "./ai-task-state.ts";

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
