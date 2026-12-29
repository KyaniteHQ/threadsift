import { z } from "zod";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import type { topicPages } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";
import { inOrder, pasteInOrder } from "./library-fixtures.ts";

const IdSchema = z.object({ id: z.number() });

export function topicId(instance: Instance, name: string): number {
  const [row] = instance.database.rows(IdSchema, "select id from topics where name = ?", name);

  if (row === undefined) throw new Error(`no Topic named ${name}`);

  return row.id;
}

export const seedTopicItems = (
  instance: Instance,
  {
    topicId: topic,
    from,
    items,
  }: Readonly<{ topicId: number | null; from: number; items: number }>,
): void => {
  const range = `with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(from + items - 1)})`;

  instance.database.script(`
    ${range}
    insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
    select i, 'other', 'link', 'https://example.com/' || i, 'https://example.com/' || i, i, ${String(topic)} from n;
    ${range}
    insert into digests (id, item_id, title, summary, key_points, generation, created_at)
    select i, i, 'T', 'S', '["K"]', 0, 1 from n;`);
};

function pasteInto(instance: Instance, topic: string, slugs: ReadonlyArray<string>) {
  return pasteInOrder(
    instance,
    slugs.map((slug) => [slug, { title: slug, topic }] as const),
  );
}

export async function pasteTopics(
  instance: Instance,
  topics: Readonly<Record<string, ReadonlyArray<string>>>,
): Promise<Readonly<Record<string, ReadonlyArray<number>>>> {
  const made: Record<string, ReadonlyArray<number>> = {};

  await inOrder(Object.entries(topics), async ([topic, slugs]) => {
    made[topic] = await pasteInto(instance, topic, slugs);
  });

  return made;
}

export function storePage(
  instance: Instance,
  topic: string,
  {
    builtFrom,
    overview = "An overview.",
    failure = null,
  }: Readonly<
    Partial<Pick<typeof topicPages.$inferSelect, "overview" | "failure">> & {
      builtFrom: "all" | ReadonlyArray<number>;
    }
  >,
): void {
  const only = builtFrom === "all" ? "" : `and digests.item_id in (${builtFrom.join(", ")})`;

  instance.database.exec(
    `insert or replace into topic_pages (topic_id, overview, revision, built_from, failure)
     select topics.id, ?, 1, coalesce((select json_group_array(json_object('item', digests.item_id, 'digest', digests.id)) from digests join items on items.id = digests.item_id where items.topic_id = topics.id ${only}), '[]'), ?
     from topics where topics.name = ?`,
    overview,
    failure,
    topic,
  );
}

export const overviewOf = async (instance: Instance, key: string) =>
  (await instance.read("GET", `/api/topics/${key}`, TopicPageSchema)).overview;

export const overviewJobs = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), topic_id: z.number(), state: z.string() }),
    "select id, topic_id, state from jobs where kind = 'topic_overview' order by id",
  );

export const failureOf = (instance: Instance, topic: string): string | null | undefined =>
  instance.database.rows(
    z.object({ failure: z.string().nullable() }),
    "select topic_pages.failure as failure from topic_pages join topics on topics.id = topic_pages.topic_id where topics.name = ?",
    topic,
  )[0]?.failure;
