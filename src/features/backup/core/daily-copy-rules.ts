import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { digestOf } from "../../../core/contract/encoding.ts";
import { SETTLE_MS } from "../../../core/contract/export-contract.ts";
import type { InstanceConfig } from "../../../core/contract/instance-config.ts";
import { EXPORT_ENDED } from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { keptLongEnough } from "../../../core/kernel/sql-expressions.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { NEWEST_APPLIED, buildLayout } from "./export-format.ts";

export function currentLayout({ config, crypto }: Pick<JobPorts, "config" | "crypto">): string {
  return digestOf(crypto, buildLayout(config.newestMigration));
}

export function databaseIsOfThisBuild({ newestMigration }: Readonly<InstanceConfig>): SQL {
  return sql`${NEWEST_APPLIED} = ${newestMigration}`;
}

export function inBucket({ place }: CopyBucket): SQL {
  return sql`substr(${exportRuns.copyUrl}, 1, ${place.length}) = ${place}`;
}

export function owedDeletion(bucket: CopyBucket, now: number): SQL {
  const abandoned = sql`${exportRuns.copyState} = 'open' and ${EXPORT_ENDED} and ${keptLongEnough(exportRuns.updatedAt, SETTLE_MS, now)}`;

  return sql`${inBucket(bucket)} and (${exportRuns.copyState} = 'removing' or (${abandoned}))`;
}

export type CopyRun = ExportRow & { readonly copyUrl: string };

export function isCopy(run: Readonly<ExportRow>): run is CopyRun {
  return run.copyUrl !== null;
}

export function runOf(ports: JobPorts, exportId: number) {
  const { dailyCopy } = ports.config;
  const current =
    dailyCopy.kind === "none"
      ? sql`0`
      : sql`${inBucket(dailyCopy)} and ${exportRuns.copyLayout} = ${currentLayout(ports)}`;

  return ports.db
    .select({ run: exportRuns, copyIsCurrent: sql<number | null>`${current}` })
    .from(exportRuns)
    .where(eq(exportRuns.id, exportId));
}
