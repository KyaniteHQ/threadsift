import { eq, getTableColumns } from "drizzle-orm";
import { z } from "zod";

import type { SuppliedDigest } from "../contract/digest-schema.ts";
import { StoredJudgedSchema } from "../contract/x-verdict.ts";
import type { Judged } from "../contract/x-verdict.ts";
import { VerifiedXThreadSchema } from "../contract/x-wire.ts";
import type { XThreadValue } from "../contract/x-wire.ts";
import { readSuppliedDigest } from "../digest-state/supplied-digest.ts";
import type { Database } from "../kernel/database.ts";
import { parsedJson } from "../kernel/parsed-json.ts";
import { xVerifications } from "../schema/schema.ts";
import { highlightedComments } from "./highlighted-comments.ts";

const CommentIdsSchema = z.array(z.string());

export interface Verification {
  readonly revision: number;
  readonly thread: XThreadValue;
  readonly digest: SuppliedDigest | null;
  readonly judged: Judged;
}

export const VERIFICATION_INPUT = {
  key: xVerifications.itemId,
  version: xVerifications.revision,
} as const;

type StoredVerification =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable"; readonly revision: number }
  | { readonly kind: "readable"; readonly verification: Verification };

export async function verificationOf(db: Database, itemId: number): Promise<StoredVerification> {
  const [row] = await db
    .select({ ...getTableColumns(xVerifications), highlighted: highlightedComments(itemId) })
    .from(xVerifications)
    .where(eq(xVerifications.itemId, itemId));

  if (row === undefined) return { kind: "missing" };

  const judged = StoredJudgedSchema.safeParse(row.judged);
  const thread = parsedJson(VerifiedXThreadSchema, row.thread);

  return judged.success && thread !== null
    ? {
        kind: "readable",
        verification: {
          revision: row.revision,
          digest: row.digest === null ? null : readSuppliedDigest(row.digest),
          thread: {
            ...thread,
            highlighted: parsedJson(CommentIdsSchema, row.highlighted) ?? [],
          },
          judged: judged.data,
        },
      }
    : { kind: "unreadable", revision: row.revision };
}
