import { and, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { aiTasks, items } from "../schema/schema.ts";
import { ENDED, TEXT_DROPPED, UNANSWERED } from "./ai-task-state.ts";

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
