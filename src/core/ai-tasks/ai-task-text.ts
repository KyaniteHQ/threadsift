import { and, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { aiTasks, items } from "../schema/schema.ts";
import { ENDED, TEXT_DROPPED, UNANSWERED } from "./ai-task-state.ts";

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

function sentReply(replyIds: ReadonlyArray<string>): SQL {
  return sql`exists (select 1 from json_each(${JSON.stringify(replyIds)}) as gone where instr(${aiTasks.inputs}, '"id":' || json_quote(gone.value)) > 0)`;
}

export function holdsSentReply(itemId: number, replyIds: ReadonlyArray<string>): SQL {
  return sql`(${aiTasks.kind} = 'digest' and ${aiTasks.itemId} = ${itemId} and ${UNANSWERED} and ${sentReply(replyIds)})`;
}

export function sentRepliesCleared(db: Database, itemId: number, replyIds: ReadonlyArray<string>) {
  const generation = db
    .select({ generation: items.generation })
    .from(items)
    .where(eq(items.id, itemId));
  const sent = sentReply(replyIds);
  const stillUsable = sql`(${UNANSWERED} and ${aiTasks.inputRevision} = ${generation} and not ${sent})`;

  return db
    .update(aiTasks)
    .set({
      ...TEXT_DROPPED,
      result: sql`case when ${ENDED} then null else ${aiTasks.result} end`,
    })
    .where(and(eq(aiTasks.kind, "digest"), eq(aiTasks.itemId, itemId), not(stillUsable)));
}
