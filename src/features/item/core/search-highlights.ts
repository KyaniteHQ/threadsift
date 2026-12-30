import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, searchParts } from "../../../core/schema/schema.ts";
import { ownersIn } from "./search.ts";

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
        eq(searchParts.kind, "highlight"),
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
            folded: sql<string>`${searchText(exact)}`.as("folded"),
          })
          .from(highlights)
          .innerJoin(items, sql`${items.id} = ${highlights.itemId}`)
          .where(and(sql`${scope}`, eq(highlights.exact, exact), notExists(isIndexed(db))))
          .orderBy(highlights.id),
      ),
    ),
  ] as const;
}
