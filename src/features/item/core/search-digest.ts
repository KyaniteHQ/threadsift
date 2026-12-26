import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { commentPartWrites, digestPartWrites } from "./search.ts";

export interface IndexedDigest {
  readonly title: string;
  readonly summary: string;
  readonly tagNames: ReadonlyArray<string>;
}

export function digestIndexed(
  db: Database,
  itemId: number,
  { title, summary, tagNames }: Readonly<IndexedDigest>,
  comments: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const scope = eq(items.id, itemId);

  return [
    ...digestPartWrites(db, scope, { title, summary }, tagNames),
    ...commentPartWrites(db, scope, comments),
  ];
}
