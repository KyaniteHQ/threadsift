import { and, eq, exists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";
import type { PlannedWithdrawal } from "./x-check-withdraw.ts";

export interface Reply {
  readonly itemId: number;
  readonly kept: boolean;
}

const QUOTE_ID = sql`json_extract(quote.value, '$.id')`;

const FOLLOW_UP_ID = sql`follow.value`;

const NOT_ABSENT = sql`${items.xNote} is not 'x-post-absent'`;

const X_REPLY = and(eq(threadComments.source, "x"), eq(threadComments.kind, "comment"));

function chunksOf(values: ReadonlyArray<string>): ReadonlyArray<string> {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
}

export function among(column: Readonly<SQLWrapper>, ids: ReadonlyArray<string>): SQL {
  const chunks = chunksOf(ids).map((json) => sql`${column} in ${listed(json)}`);

  return sql`(${sql.join(chunks, sql` or `)})`;
}

export function repliesAmong(ids: ReadonlyArray<string>) {
  return and(X_REPLY, among(threadComments.id, ids));
}

function quotingWhere(db: Database, condition: SQL | undefined) {
  return db
    .selectDistinct({ itemId: threads.itemId })
    .from(threads)
    .innerJoin(sql`json_each(${threads.xAttribution}) as author`, sql`1`)
    .innerJoin(sql`json_each(author.value, '$.quotes') as quote`, sql`1`)
    .where(condition);
}

function followingWhere(db: Database, condition: SQL | undefined) {
  return db
    .selectDistinct({ itemId: threads.itemId })
    .from(threads)
    .innerJoin(sql`json_each(${threads.followUpIds}) as follow`, sql`1`)
    .where(condition);
}

function repliesWhere(db: Database, condition: SQL | undefined) {
  return db
    .select({ itemId: threadComments.itemId, kept: threadComments.kept })
    .from(threadComments)
    .where(condition);
}

function storedAmong(db: Database, itemId: number, ids: ReadonlyArray<string>) {
  const ofThread = eq(threads.itemId, itemId);
  const ofReply = and(eq(threadComments.itemId, itemId), repliesAmong(ids));
  const quote = exists(quotingWhere(db, and(ofThread, among(QUOTE_ID, ids))));
  const followUp = exists(followingWhere(db, and(ofThread, among(FOLLOW_UP_ID, ids))));
  const keptReply = exists(repliesWhere(db, and(ofReply, eq(threadComments.kept, true))));

  return {
    passage: sql`(${quote} or ${followUp} or ${keptReply})`,
    reply: exists(repliesWhere(db, ofReply)),
  };
}

function rootUnwithdrawn(db: Database, itemId: number): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(items)
      .where(and(eq(items.id, itemId), NOT_ABSENT)),
  );
}

export interface Sought {
  readonly itemId: number;
  readonly rootDeleted: boolean;
  readonly gone: ReadonlyArray<string>;
}

export type StoredNow =
  | PlannedWithdrawal
  | { readonly after: "replies"; readonly stillStored: SQL };

export async function storedNow(
  db: Database,
  { itemId, rootDeleted, gone }: Readonly<Sought>,
): Promise<StoredNow | null> {
  const { passage, reply } = storedAmong(db, itemId, gone);
  const [found] = await db
    .select({
      address: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
      unwithdrawn: sql`${rootUnwithdrawn(db, itemId)}`.mapWith(Boolean),
      passage: sql`${passage}`.mapWith(Boolean),
      reply: sql`${reply}`.mapWith(Boolean),
    })
    .from(items)
    .where(eq(items.id, itemId));

  if (found === undefined) return null;

  const whole = { itemId, address: found.address, normalizedUrl: found.normalizedUrl };

  if (rootDeleted && found.unwithdrawn) {
    return { ...whole, after: "absent", stillStored: rootUnwithdrawn(db, itemId) };
  }

  if (found.passage) return { ...whole, after: "refresh", stillStored: passage };

  if (found.reply) return { after: "replies", stillStored: sql`(${reply} and not ${passage})` };

  return null;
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
      repliesWhere(db, and(X_REPLY, sql`${threadComments.id} in ${listed(json)}`)),
    ),
  );

  return found.flat();
}

export async function quotingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) => quotingWhere(db, sql`${QUOTE_ID} in ${listed(json)}`)),
  );

  return found.flat().map(({ itemId }) => itemId);
}

export async function followingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) => followingWhere(db, sql`${FOLLOW_UP_ID} in ${listed(json)}`)),
  );

  return found.flat().map(({ itemId }) => itemId);
}
