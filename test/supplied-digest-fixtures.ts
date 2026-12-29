import { eq } from "drizzle-orm";

import type { SuppliedDigest } from "../src/core/contract/digest-schema.ts";
import { digestSupplied } from "../src/core/digest-state/supplied-digest.ts";
import { items } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";

export const DIGEST = {
  title: "Backing up SQLite safely",
  topic: "Databases",
  tags: ["sqlite", "backups"],
  summary:
    "Use the online backup command, not a file copy.\nCheck the copy opens before trusting it.",
  keyPoints: ["A file copy can tear a page", "The backup command is safe while writers run"],
};

export async function supplyDigest(
  instance: Instance,
  itemId: number,
  digest: Readonly<SuppliedDigest>,
): Promise<void> {
  const { db } = instance.core;

  await db.batch(digestSupplied(db, eq(items.id, itemId), digest));
}
