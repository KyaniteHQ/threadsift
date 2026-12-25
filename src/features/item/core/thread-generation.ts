import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { digestGenerationBy } from "../../../core/digest-state/digest-stored.ts";
import type { DigestRule } from "../../../core/digest-state/digest-stored.ts";
import { threads } from "../../../core/schema/schema.ts";

export function publishedGeneration(
  itemId: number | Readonly<SQLWrapper>,
  rule: DigestRule = "current",
) {
  return sql`select ${threads.generation} from ${threads} where ${threads.itemId} = ${itemId} and ${threads.generation} = ${digestGenerationBy(itemId, rule)}`;
}

export function latestGeneration(itemId: number | Readonly<SQLWrapper>) {
  return sql`select max(${threads.generation}) from ${threads} where ${threads.itemId} = ${itemId}`;
}

export function readGeneration(
  itemId: number | Readonly<SQLWrapper>,
  rule: DigestRule = "current",
) {
  const published = publishedGeneration(itemId, rule);

  return sql<number | null>`coalesce((${published}), (${latestGeneration(itemId)}))`;
}

export function digestCoversThread(
  itemId: number | Readonly<SQLWrapper>,
  rule: DigestRule = "current",
): SQL {
  return sql`exists (${publishedGeneration(itemId, rule)})`;
}

export function noThreadFor(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`${readGeneration(itemId)} is null`;
}
