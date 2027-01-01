import { and, eq, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import { xNormalizedUrl } from "../../../core/contract/links.ts";
import { hasOpenJobOf } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { digestXPosts, items, threadComments, xPosts } from "../../../core/schema/schema.ts";
import { awaitsWithdrawal } from "../../item/core/content-withdraw.ts";
import { markedXReplies } from "../../item/core/withdrawal-read.ts";

function eachChunk<Found>(
  values: ReadonlyArray<string | number>,
  select: (json: string) => PromiseLike<Found>,
): Promise<ReadonlyArray<Found>> {
  return Promise.all(
    jsonArrays(values.map((value) => JSON.stringify(value))).map((json) => select(json)),
  );
}

async function inChunks<Row>(
  values: ReadonlyArray<string | number>,
  select: (json: string) => PromiseLike<ReadonlyArray<Row>>,
): Promise<ReadonlyArray<Row>> {
  return (await eachChunk(values, select)).flat();
}

export function rootItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Pick<Unrefreshed, "itemId" | "normalizedUrl">>> {
  return inChunks(
    ids.map((id) => xNormalizedUrl(id)),
    (json) =>
      db
        .select({ itemId: items.id, normalizedUrl: items.normalizedUrl })
        .from(items)
        .where(
          and(eq(items.source, "x"), awaitsWithdrawal(), amongJson(items.normalizedUrl, json)),
        ),
  );
}

export function unrefreshed(downloadedAt: number) {
  return sql`(${items.fetchedAt} is null or ${items.fetchedAt} <= ${downloadedAt}) and not ${hasOpenJobOf(INTAKE_JOB_KINDS)}`;
}

export interface Unrefreshed {
  readonly itemId: number;
  readonly normalizedUrl: string;
  readonly originalUrl: string;
}

export function unrefreshedItemsOf(
  db: Database,
  itemIds: ReadonlyArray<number>,
  due: SQL,
): Promise<ReadonlyArray<Unrefreshed>> {
  return inChunks(itemIds, (json) =>
    db
      .select({
        itemId: items.id,
        normalizedUrl: items.normalizedUrl,
        originalUrl: items.originalUrl,
      })
      .from(items)
      .where(and(amongJson(items.id, json), due)),
  );
}

export interface Stored {
  readonly itemId: number;
  readonly id: string;
}

function replies(db: Database, json: string) {
  return db
    .selectDistinct({ itemId: threadComments.itemId, id: threadComments.id })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.source, "x"),
        eq(threadComments.kind, "comment"),
        amongJson(threadComments.id, json),
      ),
    );
}

export function repliesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) => replies(db, json));
}

function repliesOrMarked(db: Database, json: string) {
  const marked = markedXReplies(db).as("marked");

  return replies(db, json).union(
    db
      .select({ itemId: marked.itemId, id: marked.id })
      .from(marked)
      .where(amongJson(marked.id, json)),
  );
}

function passages(db: Database, json: string) {
  return db
    .select({ itemId: xPosts.itemId, id: xPosts.id })
    .from(xPosts)
    .innerJoin(items, eq(items.id, xPosts.itemId))
    .where(and(eq(items.source, "x"), ne(xPosts.role, "post"), amongJson(xPosts.id, json)));
}

export function passagesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) => passages(db, json));
}

function leftOut(db: Database, json: string) {
  return db
    .select({ itemId: digestXPosts.itemId, id: digestXPosts.id })
    .from(digestXPosts)
    .innerJoin(items, eq(items.id, digestXPosts.itemId))
    .where(and(eq(items.source, "x"), amongJson(digestXPosts.id, json)));
}

export async function goneParts(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<Readonly<{ passages: ReadonlyArray<Stored>; replies: ReadonlyArray<Stored> }>> {
  const found = await eachChunk(ids, (json) =>
    db.batch([passages(db, json).union(leftOut(db, json)), repliesOrMarked(db, json)]),
  );

  return {
    passages: found.flatMap(([inText]) => inText),
    replies: found.flatMap(([, answers]) => answers),
  };
}

export function leftOutOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) => leftOut(db, json));
}
