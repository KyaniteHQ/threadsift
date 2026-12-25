import { CheckCursorSchema } from "../../../core/contract/restore-check-contract.ts";
import { entering } from "../../../core/contract/restore-contract.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { appliedMigration, tableOfOtherBuild } from "../../archive/core/export-format.ts";
import type { ZipSource } from "../../archive/core/zip-read.ts";
import { changeWrites, tablesOverItemLimit } from "./restore-changes.ts";
import { advance, rowsMatch } from "./restore-check-scan.ts";
import type { Env } from "./restore-check-scan.ts";
import { checkedTables, readManifest } from "./restore-check.ts";
import { RestoreRefused, restoreRefusalOf } from "./restore-refusal.ts";
import type { RefusalDetail } from "./restore-refusal.ts";
import { readRestoreDirectory } from "./restore-source.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit, steppedUnit } from "./restore-unit.ts";

async function readRelease(
  { db, config }: Pick<JobPorts, "db" | "config">,
  source: Readonly<ZipSource>,
): Promise<Release> {
  const [directory, migration] = await Promise.all([
    readRestoreDirectory(source, config.installTarget),
    appliedMigration(db),
  ]);
  const manifest = await readManifest(source, directory, migration);
  const other = tableOfOtherBuild(manifest);

  if (other !== null) {
    throw new RestoreRefused(
      "other-build",
      `The export stores other fields of the table ${other} than this build`,
    );
  }

  return { directory, manifest };
}

async function environment(
  ports: Pick<JobPorts, "db" | "config">,
  source: Readonly<ZipSource>,
): Promise<Env> {
  const release = await readRelease(ports, source);

  return { source, ...release, layout: checkedTables(release) };
}

function refusedUnit(
  db: JobPorts["db"],
  run: Readonly<RestoreRow>,
  { code, message }: Readonly<RefusalDetail>,
  cause: unknown,
): JobOutcome {
  logFailure("restore-check-refused", { restoreId: run.id, failure: code, message }, cause);

  return endedUnit(db, run, { state: "failed", failure: code, updatedAt: Date.now() });
}

type VerifiedRelease =
  | { readonly kind: "current"; readonly release: Release }
  | { readonly kind: "refused"; readonly outcome: JobOutcome };

export async function verifiedRelease(
  ports: Pick<JobPorts, "db" | "config">,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
): Promise<VerifiedRelease> {
  try {
    return { kind: "current", release: await readRelease(ports, source) };
  } catch (error) {
    const refusal = restoreRefusalOf(error);

    if (refusal?.code !== "other-release" && refusal?.code !== "other-build") throw error;

    return { kind: "refused", outcome: refusedUnit(ports.db, run, refusal, error) };
  }
}

export async function checkUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
): Promise<JobOutcome> {
  const { db } = ports;

  try {
    const cursor = CheckCursorSchema.parse(JSON.parse(run.cursor));
    const env = await environment(ports, source);
    const { at, changed, held } = await advance(env, cursor);
    const noted = changeWrites(db, [...changed, ...held]);

    if (cursor.entry < env.directory.entries.length) {
      return steppedUnit(db, run, { cursor: JSON.stringify(at) }, noted);
    }

    rowsMatch(env, at);
    const over = await tablesOverItemLimit(db);

    if (over !== undefined) {
      throw new RestoreRefused(
        "format",
        `The export holds more rows of the table ${over} for one Item than the Reader shows`,
      );
    }

    return steppedUnit(db, run, entering("tables"), noted);
  } catch (error) {
    const refusal = restoreRefusalOf(error);

    if (refusal === null) throw error;

    return refusedUnit(db, run, refusal, error);
  }
}
