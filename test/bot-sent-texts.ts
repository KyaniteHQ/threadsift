import type { Instance } from "./instance.ts";

export function keepSentTexts(instance: Instance): void {
  instance.database.script(`
    create table if not exists sent_texts (task_id integer primary key, text text not null, context text);
    create trigger if not exists sent_texts_kept after insert on ai_tasks when new.executor = 'grok-bot'
      begin insert or replace into sent_texts values (new.id, new.inputs, new.context); end;`);
}
