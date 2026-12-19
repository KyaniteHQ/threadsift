import { eq } from "drizzle-orm";

import type { SuppliedDigest } from "../src/core/contract/digest-schema.ts";
import { items } from "../src/core/kernel/schema.ts";
import { digestSupplied } from "../src/core/kernel/supplied-digest.ts";
import type { Instance } from "./instance.ts";

export async function supplyDigest(
  instance: Instance,
  itemId: number,
  digest: Readonly<SuppliedDigest>,
): Promise<void> {
  const { db } = instance.core;

  await db.batch(digestSupplied(db, eq(items.id, itemId), digest));
}
