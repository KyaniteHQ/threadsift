import assert from "node:assert/strict";

import { z } from "zod";

import type { Instance } from "./instance.ts";

export function keepSentTexts(instance: Instance): void {
  instance.database.script(`
    create table if not exists sent_texts (task_id integer primary key, text text not null);
    create trigger if not exists sent_texts_kept after insert on ai_tasks when new.executor = 'grok-bot'
      begin insert or replace into sent_texts values (new.id, new.inputs); end;`);
}

export function sentInputOf(instance: Instance, taskId: number): string {
  const [task] = instance.database.rows(
    z.object({ inputs: z.string() }),
    "select inputs from ai_tasks where id = ?",
    taskId,
  );

  assert.ok(task !== undefined, `no task ${String(taskId)}`);
  return task.inputs;
}
