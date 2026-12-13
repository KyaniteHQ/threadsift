import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { currentDigestGeneration } from "../../../core/kernel/digest-stored.ts";
import { threads } from "../../../core/kernel/schema.ts";

export function publishedGeneration(itemId: number | Readonly<SQLWrapper>) {
  return sql`select ${threads.generation} from ${threads} where ${threads.itemId} = ${itemId} and ${threads.generation} = ${currentDigestGeneration(itemId)}`;
}

export function latestGeneration(itemId: number | Readonly<SQLWrapper>) {
  return sql`select max(${threads.generation}) from ${threads} where ${threads.itemId} = ${itemId}`;
}

export function readGeneration(itemId: number | Readonly<SQLWrapper>) {
  const published = publishedGeneration(itemId);

  return sql<number | null>`coalesce((${published}), (${latestGeneration(itemId)}))`;
}

export function digestCoversThread(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (${publishedGeneration(itemId)})`;
}
