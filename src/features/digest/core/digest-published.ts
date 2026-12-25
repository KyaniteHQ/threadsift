import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { commentPartWrites, digestPartWrites } from "../../item/core/search.ts";

export function digestIndexed(
  db: Database,
  { itemId, title, summary }: Readonly<Record<"title" | "summary", string> & { itemId: number }>,
  { tagNames, comments }: Readonly<Record<"tagNames" | "comments", ReadonlyArray<string>>>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const scope = eq(items.id, itemId);

  return [
    ...digestPartWrites(db, scope, { title, summary }, tagNames),
    ...commentPartWrites(db, scope, comments),
  ];
}
