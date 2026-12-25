import { not } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among, onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import { items } from "../../../core/schema/schema.ts";
import { partChunks } from "./search-chunks.ts";
import { PART_GROUPS } from "./search-part-groups.ts";
import { manyWritten, replacing } from "./search.ts";

export interface TagParts {
  readonly itemId: number;
  readonly names: ReadonlyArray<string>;
}

export function itemTagsIndexed(
  db: Database,
  parts: ReadonlyArray<Readonly<TagParts>>,
  onlyIf: Readonly<SQLWrapper>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const scope = onlyWhen(
    among(
      items.id,
      parts.map(({ itemId }) => itemId),
    ),
    onlyIf,
  );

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
