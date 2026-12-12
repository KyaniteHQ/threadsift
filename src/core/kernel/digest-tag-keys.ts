import { eq } from "drizzle-orm";
import { z } from "zod";

import { catalogKey } from "../contract/catalog-key.ts";
import type { Database } from "./database.ts";
import { storedTags } from "./digest-stored.ts";
import { digests } from "./schema.ts";

const TagListSchema = z.array(z.string());

function distinctKeys(names: ReadonlyArray<string>): string {
  return JSON.stringify([...new Set(names.map((name) => catalogKey(name)))].toSorted());
}

export async function sameKeyedTags(
  db: Database,
  itemId: number,
  published: ReadonlyArray<string>,
): Promise<string | null> {
  const [row] = await db
    .select({ tags: storedTags })
    .from(digests)
    .where(eq(digests.itemId, itemId));

  if (row?.tags === undefined || row.tags === null) return null;

  const names = TagListSchema.safeParse(JSON.parse(row.tags));

  return names.success && distinctKeys(names.data) === distinctKeys(published) ? row.tags : null;
}
