import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import journal from "../../../../migrations/meta/_journal.json" with { type: "json" };
import {
  COPY_KEPT_MS,
  FULLEST_COPY_KEPT_MS,
  GOOD_COPIES_KEPT,
} from "../../../core/contract/daily-copy-contract.ts";
import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { digestOf } from "../../../core/contract/encoding.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { keptLongEnough } from "../../../core/kernel/sql-expressions.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { NEWEST_APPLIED, buildLayout } from "./export-format.ts";

const NEWEST_MIGRATION = `${String(journal.entries.at(-1)?.tag)}.sql`;

export const DATABASE_IS_OF_THIS_BUILD = sql`${NEWEST_APPLIED} = ${NEWEST_MIGRATION}`;

export function currentLayout({ crypto }: Pick<JobPorts, "crypto">): string {
  return digestOf(crypto, buildLayout(NEWEST_MIGRATION));
}

export function inBucket(
  { place }: CopyBucket,
  url: Readonly<SQLWrapper> = exportRuns.copyUrl,
): SQL {
  return sql`substr(${url}, 1, ${place.length}) = ${place}`;
}

function heldBy(tally: Readonly<SQLWrapper>): SQL {
  return sql`(json_extract(${tally}, '$.held.items') + json_extract(${tally}, '$.held.waitingLinks'))`;
}

function itemsOf(tally: Readonly<SQLWrapper>): SQL {
  return sql`coalesce(json_extract(${tally}, '$.held.items'), json_extract(${tally}, '$.tables.items.rows'), 0)`;
}

function holdsSomething(tally: Readonly<SQLWrapper>): SQL {
  return sql`${itemsOf(tally)} + coalesce(json_extract(${tally}, '$.held.waitingLinks'), json_extract(${tally}, '$.tables.waiting_links.rows'), 0) > 0`;
}

export const COPY_HOLDS_SOMETHING = holdsSomething(exportRuns.tally);

export function hasReplacements(bucket: CopyBucket): SQL {
  return sql`(select count(*) from ${exportRuns} as newer where newer.id > ${exportRuns}.id and newer.copy_state = 'good' and ${inBucket(bucket, sql`newer.copy_url`)} and ${heldBy(sql`newer.tally`)} > 0) >= ${GOOD_COPIES_KEPT}`;
}

function fullestCopy(bucket: CopyBucket, now: number): SQL {
  const newest = sql`(select ${itemsOf(sql`newest.tally`)} from ${exportRuns} as newest where newest.copy_state = 'good' and ${inBucket(bucket, sql`newest.copy_url`)} and ${holdsSomething(sql`newest.tally`)} order by newest.id desc limit 1)`;
  const held = itemsOf(sql`fuller.tally`);

  return sql`(select fuller.id from ${exportRuns} as fuller where fuller.copy_state = 'good' and ${inBucket(bucket, sql`fuller.copy_url`)} and not ${keptLongEnough(sql`fuller.created_at`, FULLEST_COPY_KEPT_MS, now)} and ${held} > 0 and ${held} >= 2 * ${newest} order by ${held} desc, fuller.id desc limit 1)`;
}

export function isReplaced(bucket: CopyBucket, now: number): SQL {
  return sql`${inBucket(bucket)} and ${keptLongEnough(exportRuns.createdAt, COPY_KEPT_MS, now)} and ${hasReplacements(bucket)} and ${exportRuns}.id is not ${fullestCopy(bucket, now)}`;
}

export type CopyRun = ExportRow & { readonly copyUrl: string };

export function isCopy(run: Readonly<ExportRow>): run is CopyRun {
  return run.copyUrl !== null;
}

export function runWithCopyCheck(ports: JobPorts, exportId: number) {
  const { dailyCopy } = ports.config;
  const current =
    dailyCopy.kind === "none"
      ? sql`0`
      : sql`${inBucket(dailyCopy)} and ${exportRuns.copyLayout} = ${currentLayout(ports)} and ${heldBy(exportRuns.tally)} is not 0`;

  return ports.db
    .select({ run: exportRuns, copyIsCurrent: sql<boolean | null>`${current}`.mapWith(Boolean) })
    .from(exportRuns)
    .where(eq(exportRuns.id, exportId));
}
