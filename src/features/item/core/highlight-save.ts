import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type {
  CreateHighlightRequest,
  HighlightTarget,
} from "../../../core/contract/highlight-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { highlights, items } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { readGeneration } from "../../thread/core/thread-generation.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import { highlightPartWrites } from "./search-highlights.ts";

function revisionHolds(itemId: number, target: Readonly<HighlightTarget>, revision: number): SQL {
  const current = target.kind === "post" ? items.generation : readGeneration(items.id);

  return sql`exists (select 1 from ${items} where ${items.id} = ${itemId} and ${current} = ${revision})`;
}

export function existingHighlight(
  db: Database,
  itemId: number,
  { target, selector }: Readonly<CreateHighlightRequest>,
) {
  return db
    .select()
    .from(highlights)
    .where(
      and(
        eq(highlights.itemId, itemId),
        target.kind === "post"
          ? sql`${highlights.commentId} is null`
          : eq(highlights.commentId, target.commentId),
        eq(highlights.status, "attached"),
        eq(highlights.start, selector.hint),
        eq(highlights.exact, selector.exact),
      ),
    );
}

function highlightInsert(
  db: Database,
  itemId: number,
  { target, selector }: Readonly<CreateHighlightRequest>,
) {
  return db.insert(highlights).values({
    itemId,
    commentId: target.kind === "post" ? null : target.commentId,
    ...selector,
    createdAt: Date.now(),
    status: "attached",
    start: selector.hint,
  });
}

export type SavedHighlight = Readonly<{ row: HighlightRow; itemRevision: number }>;

export function saveHighlight(
  db: Database,
  itemId: number,
  request: Readonly<CreateHighlightRequest>,
  shown: ShownLibrary,
): Promise<SavedHighlight | null | Closed> {
  const item = eq(items.id, itemId);

  return whileOpen(async () => {
    const written = await heldBatch(
      db,
      [
        highlightInsert(db, itemId, request).returning(),
        revisionRead(db, itemId),
        ...highlightPartWrites(db, item, [request.selector.exact]),
        ...STALE.itemChanged(db, item),
      ] as const,
      sql`${showsLibrary(shown)} and ${revisionHolds(itemId, request.target, request.revision)} and not exists ${existingHighlight(db, itemId, request)}`,
    );
    const [[row] = [], revised = []] = written ?? [];

    return row === undefined ? null : { row, itemRevision: revisionOf(itemId, revised) };
  });
}
