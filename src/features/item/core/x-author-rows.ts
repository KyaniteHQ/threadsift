import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { media, xAuthors } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";

export function authorWrites(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  { authors = [] }: Readonly<Pick<StoredThread, "authors">>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db.delete(xAuthors).where(eq(xAuthors.itemId, itemId)),
    ...jsonArrays(authors.map((author) => JSON.stringify(author))).map((json) =>
      db.insert(xAuthors).select(
        db
          .select({
            itemId: sql<number>`${itemId}`.as("item_id"),
            handle: sql<string>`json_extract(value, '$.handle')`.as("handle"),
            displayName: sql<string | null>`json_extract(value, '$.displayName')`.as(
              "display_name",
            ),
            pictureMediaId: sql<
              number | null
            >`(select ${media.id} from ${media} where ${media.itemId} = ${itemId} and ${media.role} = 'author-picture' and ${media.sourceUrl} = json_extract(value, '$.pictureSource'))`.as(
              "picture_media_id",
            ),
          })
          .from(sql`json_each(${json})`),
      ),
    ),
  ];
}
