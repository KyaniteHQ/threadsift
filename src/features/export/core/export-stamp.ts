import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { readStampedPlan } from "../../item/core/plan-source.ts";
import { rowBytes } from "./export-records.ts";

export type Published = ReadonlyArray<readonly [id: number, stamp: string]>;

const StampSchema = z
  .tuple([
    z.unknown(),
    z.unknown(),
    z.unknown(),
    z.unknown(),
    z.unknown(),
    z.tuple([z.number().int(), z.unknown(), z.unknown()]).nullable(),
  ])
  .rest(z.unknown());

function childStamp(table: string, item: SQL, sums: SQL = sql``): SQL {
  return sql`json((select json_array(count(*), max(rowid), coalesce(sum(${rowBytes(table)}), 0)${sums}) from ${sql.identifier(table)} where item_id = ${item}))`;
}

export function stampOf(id: SQL): SQL<string | null> {
  const item = sql`stamped.id`;

  return sql<
    string | null
  >`(select json_array(stamped.generation, stamped.fetched_at, stamped.post_text_key, stamped.title, stamped.topic_id, json((select json_array(task_id, generation, created_at) from digests where item_id = ${item})), json((select json_group_array(tag_id) from (select tag_id from item_tags where item_id = ${item} order by rowid))), ${childStamp("github_repos", item)}, ${childStamp("threads", item)}, ${childStamp("thread_comments", item, sql`, coalesce(sum(kept), 0), coalesce(sum(eligible), 0)`)}, ${childStamp("media", item)}) from items as stamped where stamped.id = ${id})`;
}

export function stampOfId(id: number): SQL<string | null> {
  return stampOf(sql`${id}`);
}

export function stampedPlan(ports: Readonly<Pick<Ports, "db" | "files">>, id: number) {
  return readStampedPlan(ports, id, stampOfId);
}

export function taskOfStamp(stamp: string): number {
  const read = StampSchema.safeParse(JSON.parse(stamp));

  return read.success ? (read.data[5]?.[0] ?? 0) : 0;
}

function publishedJson(published: Published): string {
  return JSON.stringify(published);
}

export function stampsHold(published: Published): SQL {
  const list = publishedJson(published);

  return sql`(select count(*) from json_each(${list}) as held where ${stampOf(sql`json_extract(held.value, '$[0]')`)} = json_extract(held.value, '$[1]')) = json_array_length(${list})`;
}

export async function firstMissed(db: Database, published: Published): Promise<number | null> {
  const list = publishedJson(published);
  const [missed] = await db
    .select({ id: sql<number>`json_extract(held.value, '$[0]')` })
    .from(sql`json_each(${list}) as held`)
    .where(
      sql`${stampOf(sql`json_extract(held.value, '$[0]')`)} is not json_extract(held.value, '$[1]')`,
    )
    .orderBy(sql`held.key`)
    .limit(1);

  return missed?.id ?? published[0]?.[0] ?? null;
}
