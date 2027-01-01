import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import journal from "../../../../migrations/meta/_journal.json" with { type: "json" };
import {
  COPY_KEPT_LONGER_MS,
  COPY_KEPT_MS,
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

function countedIn(tally: Readonly<SQLWrapper>, table: string): SQL {
  return sql`coalesce(json_extract(${tally}, ${`$.tables.${table}.rows`}), 0)`;
}

export const COPY_HOLDS_SOMETHING = sql`coalesce(${heldBy(exportRuns.tally)}, ${countedIn(exportRuns.tally, "items")} + ${countedIn(exportRuns.tally, "waiting_links")}) > 0`;

function goodIn(bucket: CopyBucket, copy: Readonly<SQLWrapper>): SQL {
  return sql`${copy}.copy_state = 'good' and ${inBucket(bucket, sql`${copy}.copy_url`)} and ${heldBy(sql`${copy}.tally`)} > 0`;
}

function fullestCopy(bucket: CopyBucket, now: number): SQL {
  const items = sql`json_extract(fuller.tally, '$.held.items')`;
  const newest = sql`(select json_extract(newest.tally, '$.held.items') from ${exportRuns} as newest where ${goodIn(bucket, sql`newest`)} order by newest.id desc limit 1)`;

  return sql`(select fuller.id from ${exportRuns} as fuller where ${goodIn(bucket, sql`fuller`)} and not ${keptLongEnough(sql`fuller.created_at`, COPY_KEPT_LONGER_MS, now)} and ${items} > 0 and ${items} >= 2 * ${newest} order by ${items} desc, fuller.id desc limit 1)`;
}

export function isReplaced(bucket: CopyBucket, now: number): SQL {
  const newer = sql`(select count(*) from ${exportRuns} as newer where newer.id > ${exportRuns}.id and ${goodIn(bucket, sql`newer`)})`;
  const old = sql`case when ${heldBy(exportRuns.tally)} is null then ${keptLongEnough(exportRuns.createdAt, COPY_KEPT_LONGER_MS, now)} else ${keptLongEnough(exportRuns.createdAt, COPY_KEPT_MS, now)} end`;

  return sql`${inBucket(bucket)} and ${old} and ${newer} >= ${GOOD_COPIES_KEPT} and ${exportRuns}.id is not ${fullestCopy(bucket, now)}`;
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
