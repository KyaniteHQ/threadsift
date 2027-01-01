import { and, eq, gte, isNull, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_OWED_READ_NOTES } from "../../../core/contract/x-read-note.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import { NOT_FAILED } from "../../../core/jobs/item-status.ts";
import { hasOpenJob, openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { grokBotSaved } from "../../../core/kernel/provider-saved.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { items, xSettings } from "../../../core/schema/schema.ts";
import { HOLDS_POST } from "../../item/core/holds-content.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { NOT_REPEATED } from "./x-api-answer.ts";
import { itemPaid } from "./x-api-spend.ts";
import { tokenSaved } from "./x-api-token.ts";

const OWES_A_READER = and(isNull(items.xNote), eq(items.fetch, "not-requested"), NOT_FAILED);

const OWES_A_READ = and(
  eq(items.kind, "x-post"),
  or(inArray(items.xNote, X_OWED_READ_NOTES), OWES_A_READER),
  not(HOLDS_POST),
);

const UNPAID_READ = and(OWES_A_READ, not(itemPaid(items.id)));

const PAID_WITHOUT_POST = and(OWES_A_READ, itemPaid(items.id)) ?? sql`0`;

export function exportedXNote(): SQL {
  return sql`case when ${PAID_WITHOUT_POST} then ${NOT_REPEATED.note} else ${items.xNote} end`;
}

export function owedXRead() {
  return and(UNPAID_READ, not(hasOpenJob("fetch"))) ?? sql`0`;
}

export function readDaily(): SQL {
  return sql`coalesce(${UNPAID_READ} and ${xReaderSaved()}, 0)`;
}

export function xReadSince(then: Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 from ${items} where ${and(eq(items.kind, "x-post"), gte(items.fetchedAt, then), HOLDS_POST)})`;
}

export function openingXReads(db: Database, where: SQL, now: number) {
  return [
    reopenedFetch(db, where),
    openingItemJob(db, { kind: "fetch", address: sql`${items.normalizedUrl}`, now, where }),
  ] as const;
}

export function xReaderSaved() {
  return sql`case (select ${xSettings.reader} from ${xSettings}) when ${X_READER_BOT} then ${grokBotSaved()} when ${X_READER_API} then ${tokenSaved()} else ${or(grokBotSaved(), tokenSaved())} end`;
}
