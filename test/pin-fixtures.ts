import { z } from "zod";

import type { Instance } from "./instance.ts";

const AnyRowSchema = z.record(z.string(), z.unknown());

export const dump = (instance: Instance, query: string): string =>
  JSON.stringify(instance.database.rows(AnyRowSchema, query));

export const item = (
  id: number,
  tags: ReadonlyArray<number>,
  topicId: number | null = null,
): string => `
  insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
    values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', ${String(id)}, ${topicId === null ? "null" : String(topicId)});
  insert into digests (id, item_id, title, summary, key_points, generation, created_at)
    values (${String(id)}, ${String(id)}, 'T', 'S', '["K"]', 0, 1);
  ${tags.map((tag) => `insert into item_tags (item_id, tag_id) values (${String(id)}, ${String(tag)});`).join("\n")}`;

export const topicPin = (id: number, into: number): string =>
  `insert into pins (id, kind, from_key, from_name, into_topic_id, created_at) values (${String(id)}, 'topic-merge', 'ml', 'ML', ${String(into)}, 1);`;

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

export const topicNameOf = (instance: Instance, itemId: number): string | null =>
  instance.database.rows(
    z.object({ name: z.string().nullable() }),
    "select topics.name as name from items left join topics on topics.id = items.topic_id where items.id = ?",
    itemId,
  )[0]?.name ?? null;
