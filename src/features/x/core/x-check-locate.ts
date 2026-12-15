import { and, eq, exists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";

export interface Reply {
  readonly itemId: number;
  readonly id: string;
  readonly kept: boolean;
}

const QUOTE_ID = sql<string>`json_extract(quote.value, '$.id')`;

const FOLLOW_UP_ID = sql<string>`follow.value`;

const X_REPLY = and(eq(threadComments.source, "x"), eq(threadComments.kind, "comment"));

export interface Stored {
  readonly itemId: number;
  readonly id: string;
}

function chunksOf(values: ReadonlyArray<string>): ReadonlyArray<string> {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
}

function quotingWhere(db: Database, condition: SQL) {
  return db
    .selectDistinct({ itemId: threads.itemId, id: QUOTE_ID.as("quote_id") })
    .from(threads)
    .innerJoin(sql`json_each(${threads.xAttribution}) as author`, sql`1`)
    .innerJoin(sql`json_each(author.value, '$.quotes') as quote`, sql`1`)
    .where(condition);
}

function followingWhere(db: Database, condition: SQL) {
  return db
    .selectDistinct({ itemId: threads.itemId, id: FOLLOW_UP_ID.as("follow_up_id") })
    .from(threads)
    .innerJoin(sql`json_each(${threads.followUpIds}) as follow`, sql`1`)
    .where(condition);
}

export function storesAny(db: Database, itemId: number, ids: ReadonlyArray<string>): SQL {
  const sought = listed(JSON.stringify(ids));
  const quote = exists(
    quotingWhere(db, sql`${threads.itemId} = ${itemId} and ${QUOTE_ID} in ${sought}`),
  );
  const followUp = exists(
    followingWhere(db, sql`${threads.itemId} = ${itemId} and ${FOLLOW_UP_ID} in ${sought}`),
  );
  const reply = exists(
    db
      .select({ id: threadComments.id })
      .from(threadComments)
      .where(
        and(eq(threadComments.itemId, itemId), X_REPLY, sql`${threadComments.id} in ${sought}`),
      ),
  );

  return sql`(${quote} or ${followUp} or ${reply})`;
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
          and(
            eq(items.source, "x"),
            sql`${items.xNote} is not 'x-post-absent'`,
            sql`${items.normalizedUrl} in ${listed(json)}`,
          ),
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
        .where(and(X_REPLY, sql`${threadComments.id} in ${listed(json)}`)),
    ),
  );

  return found.flat();
}

export async function quotingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) => quotingWhere(db, sql`${QUOTE_ID} in ${listed(json)}`)),
  );

  return found.flat();
}

export async function followingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) => followingWhere(db, sql`${FOLLOW_UP_ID} in ${listed(json)}`)),
  );

  return found.flat();
}
