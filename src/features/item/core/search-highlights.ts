import { and, eq, inArray, notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { HIGHLIGHT_EXACT_BYTES } from "../../../core/contract/highlight-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlights, items, searchParts } from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { PART_GROUPS } from "./search-part-groups.ts";

export function foldedHighlight(exact: string): string {
  return utf8Length(exact) > HIGHLIGHT_EXACT_BYTES ? "" : searchText(exact);
}

export function highlightPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  exacts: ReadonlyArray<string>,
) {
  const owners = db
    .select({ id: items.id })
    .from(items)
    .where(sql`${scope}`);

  const current = db
    .select({ one: sql`1` })
    .from(highlights)
    .where(and(eq(highlights.id, searchParts.highlightId), eq(highlights.exact, searchParts.body)));

  const indexed = db
    .select({ one: sql`1` })
    .from(searchParts)
    .where(eq(searchParts.highlightId, highlights.id));

  return [
    db
      .delete(searchParts)
      .where(
        and(
          inArray(searchParts.itemId, owners),
          eq(searchParts.kind, PART_GROUPS.highlights[0]),
          notExists(current),
        ),
      ),
    ...[...new Set(exacts)].map((exact) =>
      db.insert(searchParts).select(
        db
          .select({
            id: sql<null>`null`.as("id"),
            itemId: items.id,
            kind: sql<SearchPartKind>`'highlight'`.as("kind"),
            body: sql<string>`${exact}`.as("body"),
            highlightId: highlights.id,
            folded: sql<string>`${foldedHighlight(exact)}`.as("folded"),
          })
          .from(highlights)
          .innerJoin(items, sql`${items.id} = ${highlights.itemId}`)
          .where(and(sql`${scope}`, eq(highlights.exact, exact), notExists(indexed)))
          .orderBy(highlights.id),
      ),
    ),
  ] as const;
}
