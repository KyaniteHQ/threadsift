import { eq } from "drizzle-orm";

import type { SuppliedDigest } from "../src/core/contract/digest-schema.ts";
import { digestSupplied } from "../src/core/digest-state/supplied-digest.ts";
import { items } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";

export async function supplyDigest(
  instance: Instance,
  itemId: number,
  digest: Readonly<SuppliedDigest>,
): Promise<void> {
  const { db } = instance.core;

  await db.batch(digestSupplied(db, eq(items.id, itemId), digest));
}
