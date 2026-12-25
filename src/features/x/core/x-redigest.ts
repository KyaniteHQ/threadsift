import { and, eq, getTableColumns, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { digestAfterFetch } from "../../../core/kernel/digest-opening.ts";
import { openedRows } from "../../../core/kernel/job-rows.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import { reanchoredComments } from "../../item/core/highlight-publish.ts";
import { itemTextReplaced } from "../../item/core/item-text-replaced.ts";
import { regeneratedItem } from "../../item/core/item-withdrawal.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { latestGeneration } from "../../thread/core/thread-generation.ts";
import { latestThreadMoved } from "../../thread/core/thread-removal.ts";
import { departedJobRows, departingOverview } from "../../wiki/core/topic-departure.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";

const DIGEST_OPENING = 1;

export function redigestReads(db: Database, itemId: number) {
  return [
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .where(and(eq(highlights.itemId, itemId), isNotNull(highlights.commentId)))
      .orderBy(highlights.id),
    db
      .select({ id: threadComments.id, body: threadComments.body })
      .from(threadComments)
      .where(
        and(
          eq(threadComments.itemId, itemId),
          sql`${threadComments.generation} is (${latestGeneration(itemId)})`,
          sql`${threadComments.id} in (select ${highlights.commentId} from ${highlights} where ${highlights.itemId} = ${itemId})`,
        ),
      ),
  ] as const;
}

interface Redigest {
  readonly generation: number;
  readonly now: number;
  readonly comments: Readonly<{
    held: ReadonlyArray<Readonly<HighlightRow>>;
    staying: ReadonlyArray<Readonly<{ id: string; body: string | null }>>;
  }>;
  readonly fetched?: Readonly<{ postText: string; title: string | null }> | null;
}

export function redigestWrites(
  db: Database,
  itemId: number,
  { generation, now, comments, fetched }: Readonly<Redigest>,
) {
  const departure = departingOverview(db, itemId, sql`null`);
  const digest = digestAfterFetch(db, { itemId, unchanged: false });
  const next = generation + 1;
  const writes: ReadonlyArray<BatchItem<"sqlite">> = [
    ...departure,
    ...derivedWrites(db, itemId, now),
    ...latestThreadMoved(db, itemId, next),
    ...reanchoredComments(db, comments.held, comments.staying),
    regeneratedItem(db, itemId, next, fetched),
    ...itemTextReplaced(db, eq(items.id, itemId), "other-text"),
    ...commentPartWrites(db, eq(items.id, itemId), []),
    ...digest,
  ];

  return {
    writes,
    opened: (results: ReadonlyArray<unknown>) => [
      ...departedJobRows(results, departure),
      ...openedRows(results, writes.length - digest.length + DIGEST_OPENING, 1),
    ],
  };
}
