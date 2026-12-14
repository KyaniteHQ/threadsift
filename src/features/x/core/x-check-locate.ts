import { and, eq, exists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";

export interface NamedPost {
  readonly itemId: number;
  readonly id: string;
}

export interface Reply extends NamedPost {
  readonly kept: boolean;
}

const QUOTE_ID = sql<string>`json_extract(quote.value, '$.id')`;

const FOLLOW_UP_ID = sql<string>`follow.value`;

function chunksOf(values: ReadonlyArray<string>): ReadonlyArray<string> {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
}

const NOT_ABSENT = sql`${items.xNote} is not 'x-post-absent'`;

export function repliesNamed(json: string) {
  return and(
    eq(threadComments.source, "x"),
    eq(threadComments.kind, "comment"),
    sql`${threadComments.id} in ${listed(json)}`,
  );
}

function quotesNamed(db: Database, json: string, itemId?: number) {
  return db
    .selectDistinct({ itemId: threads.itemId, id: QUOTE_ID })
    .from(threads)
    .innerJoin(sql`json_each(${threads.xAttribution}) as author`, sql`1`)
    .innerJoin(sql`json_each(author.value, '$.quotes') as quote`, sql`1`)
    .where(
      and(
        itemId === undefined ? undefined : eq(threads.itemId, itemId),
        sql`${QUOTE_ID} in ${listed(json)}`,
      ),
    );
}

function followUpsNamed(db: Database, json: string, itemId?: number) {
  return db
    .selectDistinct({ itemId: threads.itemId, id: FOLLOW_UP_ID })
    .from(threads)
    .innerJoin(sql`json_each(${threads.followUpIds}) as follow`, sql`1`)
    .where(
      and(
        itemId === undefined ? undefined : eq(threads.itemId, itemId),
        sql`${FOLLOW_UP_ID} in ${listed(json)}`,
      ),
    );
}

export function rootUnwithdrawn(db: Database, itemId: number): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(items)
      .where(and(eq(items.id, itemId), NOT_ABSENT)),
  );
}

export function postsStored(db: Database, itemId: number, ids: ReadonlyArray<string>): SQL {
  const json = JSON.stringify(ids);
  const reply = db
    .select({ one: sql`1` })
    .from(threadComments)
    .where(and(eq(threadComments.itemId, itemId), repliesNamed(json)));

  return sql`(${exists(quotesNamed(db, json, itemId))} or ${exists(followUpsNamed(db, json, itemId))} or ${exists(reply)})`;
}

export async function rootItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(ids.map((id) => `${X_ROOT_PREFIX}${id}`)).map((json) =>
      db
        .select({ itemId: items.id })
        .from(items)
        .where(
          and(eq(items.source, "x"), NOT_ABSENT, sql`${items.normalizedUrl} in ${listed(json)}`),
        ),
    ),
  );

  return found.flat().map(({ itemId }) => itemId);
}

export async function repliesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Reply>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .select({ itemId: threadComments.itemId, id: threadComments.id, kept: threadComments.kept })
        .from(threadComments)
        .where(repliesNamed(json)),
    ),
  );

  return found.flat();
}

export async function quotingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<NamedPost>> {
  const found = await Promise.all(chunksOf(ids).map((json) => quotesNamed(db, json)));

  return found.flat();
}

export async function followingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<NamedPost>> {
  const found = await Promise.all(chunksOf(ids).map((json) => followUpsNamed(db, json)));

  return found.flat();
}
