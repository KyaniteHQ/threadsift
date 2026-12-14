import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { readStampedPlan } from "../../item/core/plan-source.ts";
import { rowBytes } from "./export-records.ts";

type Stamped = ReadonlyArray<readonly [id: number, stamp: string, ...rest: Array<number>]>;

export type Published = ReadonlyArray<readonly [id: number, stamp: string, tries: number]>;

const GUARD_BYTES = 1_000_000;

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

export function taskOfStamp(stamp: string): number | null {
  const read = StampSchema.safeParse(JSON.parse(stamp));

  return read.success ? (read.data[5]?.[0] ?? null) : null;
}

function publishedJson(published: Stamped): string {
  return JSON.stringify(published.map(([id, stamp]) => [id, stamp]));
}

export function guardFits(published: Stamped): boolean {
  return utf8Length(publishedJson(published)) <= GUARD_BYTES;
}

export function stampsHold(published: Stamped): SQL {
  return sql`(select count(*) from json_each(${publishedJson(published)}) as held where ${stampOf(sql`json_extract(held.value, '$[0]')`)} = json_extract(held.value, '$[1]')) = ${published.length}`;
}

export async function missedIds(db: Database, published: Stamped): Promise<ReadonlyArray<number>> {
  const missed = await db
    .select({ id: sql<number>`json_extract(held.value, '$[0]')` })
    .from(sql`json_each(${publishedJson(published)}) as held`)
    .where(
      sql`${stampOf(sql`json_extract(held.value, '$[0]')`)} is not json_extract(held.value, '$[1]')`,
    );

  return missed.map(({ id }) => id);
}
