import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { unitIndexAt } from "../../../core/contract/code-points.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { inArray, notInArray } from "../../../core/kernel/sql-expressions.ts";
import { items, searchParts, threadComments } from "../../../core/schema/schema.ts";
import { ownersIn, partColumns } from "./search.ts";
import { readGeneration } from "./thread-generation.ts";
import { commentReadable } from "./thread-store.ts";

const COMMENT_CHARACTERS = 100_000;

export const INDEXED_BODY = sql<string>`iif(length(${threadComments.body}) > ${COMMENT_CHARACTERS}, substr(${threadComments.body}, 1, ${COMMENT_CHARACTERS}), ${threadComments.body})`;

function indexedBody(body: string): string {
  return body.slice(0, unitIndexAt(body, COMMENT_CHARACTERS) ?? body.length);
}

export function readableOf(itemId: Readonly<SQLWrapper>): SQL {
  return sql`${threadComments.itemId} = ${itemId} and ${threadComments.generation} = ${readGeneration(itemId)} and ${threadComments.body} is not null and ${commentReadable()}`;
}

function readableBodies(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .select({ body: INDEXED_BODY })
    .from(threadComments)
    .where(
      and(inArray(threadComments.itemId, ownersIn(db, scope)), readableOf(threadComments.itemId)),
    );
}

export function staleCommentParts(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .delete(searchParts)
    .where(
      and(
        inArray(searchParts.itemId, ownersIn(db, scope)),
        eq(searchParts.kind, "comment"),
        notInArray(searchParts.body, readableBodies(db, scope)),
      ),
    );
}

export function commentPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  comments: ReadonlyArray<Readonly<{ id: string; body: string | null }>> | undefined,
) {
  if (comments === undefined) return [];

  const parts = comments.flatMap(({ id, body }) =>
    body === null || body.trim() === ""
      ? []
      : [JSON.stringify({ c: id, f: searchText(indexedBody(body)) })],
  );
  const indexed = db
    .select({ body: searchParts.body })
    .from(searchParts)
    .where(and(inArray(searchParts.itemId, ownersIn(db, scope)), eq(searchParts.kind, "comment")));

  return [
    staleCommentParts(db, scope),
    ...jsonArrays(parts).map((json) =>
      db.insert(searchParts).select(
        db
          .selectDistinct(
            partColumns("comment", INDEXED_BODY, sql`json_extract(part.value, '$.f')`),
          )
          .from(sql`json_each(${json}) as part`)
          .crossJoin(items)
          .innerJoin(
            threadComments,
            and(readableOf(items.id), eq(threadComments.id, sql`json_extract(part.value, '$.c')`)),
          )
          .where(and(sql`${scope}`, notInArray(INDEXED_BODY, indexed))),
      ),
    ),
  ];
}
