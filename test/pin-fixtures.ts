import { z } from "zod";

import type { Instance } from "./instance.ts";

const AnyRowSchema = z.record(z.string(), z.unknown());

export const dump = (instance: Instance, query: string): string =>
  JSON.stringify(instance.database.rows(AnyRowSchema, query));

export const seedTopicItems = (
  instance: Instance,
  { topicId, from, items }: Readonly<{ topicId: number; from: number; items: number }>,
): void => {
  const range = `with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(from + items - 1)})`;

  instance.database.script(`
    ${range}
    insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
    select i, 'other', 'link', 'https://example.com/' || i, 'https://example.com/' || i, i, ${String(topicId)} from n;
    ${range}
    insert into digests (id, item_id, title, summary, key_points, generation, created_at)
    select i, i, 'T', 'S', '["K"]', 0, 1 from n;`);
};
