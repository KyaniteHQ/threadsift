import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { DigestWords } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { commentPartWrites, digestPartWrites } from "./search.ts";

export interface IndexedDigest extends DigestWords {
  readonly tagNames: ReadonlyArray<string>;
}

export function digestIndexed(
  db: Database,
  itemId: number,
  { tagNames, ...digest }: Readonly<IndexedDigest>,
  comments: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...digestPartWrites(db, eq(items.id, itemId), digest, tagNames),
    ...commentPartWrites(db, itemId, comments),
  ];
}
