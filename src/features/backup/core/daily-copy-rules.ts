import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import journal from "../../../../migrations/meta/_journal.json" with { type: "json" };
import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { digestOf } from "../../../core/contract/encoding.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { NEWEST_APPLIED, buildLayout } from "./export-format.ts";

export const NEWEST_MIGRATION = `${String(journal.entries.at(-1)?.tag)}.sql`;

export const DATABASE_IS_OF_THIS_BUILD = sql`${NEWEST_APPLIED} = ${NEWEST_MIGRATION}`;

export function currentLayout({ crypto }: Pick<JobPorts, "crypto">): string {
  return digestOf(crypto, buildLayout(NEWEST_MIGRATION));
}

export function inBucket({ place }: CopyBucket): SQL {
  return sql`substr(${exportRuns.copyUrl}, 1, ${place.length}) = ${place}`;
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
      : sql`${inBucket(dailyCopy)} and ${exportRuns.copyLayout} = ${currentLayout(ports)}`;

  return ports.db
    .select({ run: exportRuns, copyIsCurrent: sql<boolean | null>`${current}`.mapWith(Boolean) })
    .from(exportRuns)
    .where(eq(exportRuns.id, exportId));
}
