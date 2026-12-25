import { not } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";

import { hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTags, items } from "../../../core/schema/schema.ts";
import { partChunks } from "./search-chunks.ts";
import { PART_GROUPS } from "./search-part-groups.ts";
import { manyWritten, replacing } from "./search.ts";

export const siblingTags = alias(itemTags, "sibling");

export interface TagParts {
  readonly itemId: number;
  readonly names: ReadonlyArray<string>;
}

export function tagPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  parts: ReadonlyArray<Readonly<TagParts>>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    replacing(db, scope, PART_GROUPS.tags),
    ...manyWritten(
      db,
      scope,
      "tags",
      parts.flatMap(({ itemId, names }) =>
        partChunks("tags", names.join("\n")).map((body) => ({ itemId, body })),
      ),
      not(hasAheadDigest(items.id)),
    ),
  ];
}
