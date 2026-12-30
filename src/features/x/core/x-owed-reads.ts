import { and, eq, isNull, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { X_OWED_READ_NOTES } from "../../../core/contract/x-read-note.ts";
import { hasOpenJob, openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { grokBotSaved } from "../../../core/kernel/provider-saved.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { items } from "../../../core/schema/schema.ts";
import { HOLDS_POST } from "../../item/core/holds-content.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { itemPaid } from "./x-api-spend.ts";
import { tokenSaved } from "./x-api-token.ts";

const OWES_A_READER = and(isNull(items.xNote), eq(items.fetch, "not-requested"));

export function owedXRead() {
  return (
    and(
      eq(items.kind, "x-post"),
      or(inArray(items.xNote, X_OWED_READ_NOTES), OWES_A_READER),
      not(HOLDS_POST),
      sql`not (${items.xNote} is 'api-unreachable' and ${itemPaid(items.id)})`,
      not(hasOpenJob("fetch")),
    ) ?? sql`0`
  );
}

export function openingXReads(db: Database, where: SQL, now: number) {
  return [
    reopenedFetch(db, where),
    openingItemJob(db, { kind: "fetch", address: sql`${items.normalizedUrl}`, now, where }),
  ] as const;
}

export function xReaderSaved() {
  return or(grokBotSaved(), tokenSaved()) ?? sql`0`;
}
