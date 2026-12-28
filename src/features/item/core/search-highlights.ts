import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, searchParts } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import type { SearchPartKind } from "../../../core/schema/search-tables.ts";
import { partFolded } from "./search-chunks.ts";
import { PART_GROUPS } from "./search-part-groups.ts";
import { ownersIn } from "./search.ts";

const JSON_EXACT_BYTES = 100_000;

export type HighlightText = Readonly<Pick<HighlightRow, "id" | "exact">>;

function staleHighlightParts(db: Database, scope: Readonly<SQLWrapper>) {
  const current = db
    .select({ one: sql`1` })
    .from(highlights)
    .where(and(eq(highlights.id, searchParts.highlightId), eq(highlights.exact, searchParts.body)));

  return db
    .delete(searchParts)
    .where(
      and(
        inArray(searchParts.itemId, ownersIn(db, scope)),
        eq(searchParts.kind, PART_GROUPS.highlights[0]),
        notExists(current),
      ),
    );
}

function isIndexed(db: Database) {
  return db
    .select({ one: sql`1` })
    .from(searchParts)
    .where(eq(searchParts.highlightId, highlights.id));
}

export function highlightPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  exacts: ReadonlyArray<string>,
) {
  return [
    staleHighlightParts(db, scope),
    ...[...new Set(exacts)].map((exact) =>
      db.insert(searchParts).select(
        db
          .select({
            id: sql<null>`null`.as("id"),
            itemId: items.id,
            kind: sql<SearchPartKind>`'highlight'`.as("kind"),
            body: sql<string>`${exact}`.as("body"),
            highlightId: highlights.id,
            folded: sql<string>`${partFolded("highlight", exact)}`.as("folded"),
          })
          .from(highlights)
          .innerJoin(items, sql`${items.id} = ${highlights.itemId}`)
          .where(and(sql`${scope}`, eq(highlights.exact, exact), notExists(isIndexed(db))))
          .orderBy(highlights.id),
      ),
    ),
  ] as const;
}

function highlightInserted(
  db: Database,
  { from, id, exact, folded }: Readonly<{ from: SQL; id: SQL; exact: SQL; folded: SQL }>,
) {
  return db.insert(searchParts).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        itemId: highlights.itemId,
        kind: sql<SearchPartKind>`'highlight'`.as("kind"),
        body: highlights.exact,
        highlightId: highlights.id,
        folded: sql<string>`${folded}`.as("folded"),
      })
      .from(from)
      .crossJoin(highlights)
      .where(
        and(
          sql`${highlights.id} = ${id}`,
          sql`${highlights.exact} = ${exact}`,
          notExists(isIndexed(db)),
        ),
      )
      .orderBy(highlights.id),
  );
}

export function rebuiltHighlightParts(
  db: Database,
  scope: Readonly<SQLWrapper>,
  texts: ReadonlyArray<Readonly<HighlightText>>,
) {
  const large = texts.filter(({ exact }) => utf8Length(exact) > JSON_EXACT_BYTES);
  const small = texts.filter(({ exact }) => utf8Length(exact) <= JSON_EXACT_BYTES);
  const jsons = jsonArrays(
    small.map(({ id, exact }) =>
      JSON.stringify({ h: id, b: exact, f: partFolded("highlight", exact) }),
    ),
  );

  return [
    staleHighlightParts(db, scope),
    ...large.map(({ id, exact }) =>
      highlightInserted(db, {
        from: sql`(select 1)`,
        id: sql`${id}`,
        exact: sql`${exact}`,
        folded: sql`${partFolded("highlight", exact)}`,
      }),
    ),
    ...jsons.map((json) =>
      highlightInserted(db, {
        from: sql`json_each(${json}) as part`,
        id: sql`json_extract(part.value, '$.h')`,
        exact: sql`json_extract(part.value, '$.b')`,
        folded: sql`json_extract(part.value, '$.f')`,
      }),
    ),
  ] as const;
}
