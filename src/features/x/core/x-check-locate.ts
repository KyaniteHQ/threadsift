import { and, eq, ne, sql } from "drizzle-orm";

import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import { xNormalizedUrl } from "../../../core/contract/links.ts";
import { openJobsOfKinds } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { digestXPosts, items, threadComments, xPosts } from "../../../core/schema/schema.ts";
import { awaitsWithdrawal } from "../../item/core/content-withdraw.ts";

async function inChunks<Row>(
  values: ReadonlyArray<string | number>,
  select: (json: string) => PromiseLike<ReadonlyArray<Row>>,
): Promise<ReadonlyArray<Row>> {
  const found = await Promise.all(
    jsonArrays(values.map((value) => JSON.stringify(value))).map((json) => select(json)),
  );

  return found.flat();
}

export async function rootItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await inChunks(
    ids.map((id) => xNormalizedUrl(id)),
    (json) =>
      db
        .select({ itemId: items.id })
        .from(items)
        .where(
          and(eq(items.source, "x"), awaitsWithdrawal(), amongJson(items.normalizedUrl, json)),
        ),
  );

  return found.map(({ itemId }) => itemId);
}

export function unrefreshed(downloadedAt: number | null) {
  if (downloadedAt === null) return sql`1`;

  return sql`(${items.fetchedAt} is null or ${items.fetchedAt} <= ${downloadedAt}) and not exists ${openJobsOfKinds(INTAKE_JOB_KINDS)}`;
}

export async function unrefreshedItemsOf(
  db: Database,
  itemIds: ReadonlyArray<number>,
  downloadedAt: number | null,
): Promise<ReadonlyArray<number>> {
  const found = await inChunks(itemIds, (json) =>
    db
      .select({ itemId: items.id })
      .from(items)
      .where(and(amongJson(items.id, json), unrefreshed(downloadedAt))),
  );

  return found.map(({ itemId }) => itemId);
}

export interface Stored {
  readonly itemId: number;
  readonly id: string;
}

export function repliesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) =>
    db
      .select({ itemId: threadComments.itemId, id: threadComments.id })
      .from(threadComments)
      .where(
        and(
          eq(threadComments.source, "x"),
          eq(threadComments.kind, "comment"),
          amongJson(threadComments.id, json),
        ),
      ),
  );
}

function passages(db: Database, json: string) {
  return db
    .select({ itemId: xPosts.itemId, id: xPosts.id })
    .from(xPosts)
    .where(and(ne(xPosts.role, "post"), amongJson(xPosts.id, json)));
}

export function passagesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) => passages(db, json));
}

export function passagesOrDigestedOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Stored>> {
  return inChunks(ids, (json) =>
    passages(db, json).union(
      db
        .select({ itemId: digestXPosts.itemId, id: digestXPosts.id })
        .from(digestXPosts)
        .where(amongJson(digestXPosts.id, json)),
    ),
  );
}
