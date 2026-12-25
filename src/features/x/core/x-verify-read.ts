import { eq } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { StoredJudgedSchema } from "../../../core/contract/x-verdict.ts";
import type { Judged } from "../../../core/contract/x-verdict.ts";
import { StoredXThreadSchema } from "../../../core/contract/x-wire.ts";
import type { XThreadValue } from "../../../core/contract/x-wire.ts";
import { readSuppliedDigest } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { xVerifications } from "../../../core/schema/schema.ts";

export interface Verification {
  readonly revision: number;
  readonly thread: XThreadValue;
  readonly digest: SuppliedDigest | null;
  readonly judged: Judged;
}

type StoredVerification =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable"; readonly revision: number }
  | { readonly kind: "readable"; readonly verification: Verification };

export async function verificationOf(db: Database, itemId: number): Promise<StoredVerification> {
  const [row] = await db.select().from(xVerifications).where(eq(xVerifications.itemId, itemId));

  if (row === undefined) return { kind: "missing" };

  const judged = StoredJudgedSchema.safeParse(row.judged);
  const thread = parsedJson(StoredXThreadSchema, row.thread);

  return judged.success && thread !== null
    ? {
        kind: "readable",
        verification: {
          revision: row.revision,
          digest: row.digest === null ? null : readSuppliedDigest(row.digest),
          thread,
          judged: judged.data,
        },
      }
    : { kind: "unreadable", revision: row.revision };
}
