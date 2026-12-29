import { CheckCursorSchema } from "../../../core/contract/restore-check-contract.ts";
import { entering } from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { logFailure, loggable } from "../../../core/kernel/failure-log.ts";
import { keptUntilRejected } from "../../../core/kernel/kept-promise.ts";
import type { KeptPromise } from "../../../core/kernel/kept-promise.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { tableOfOtherBuild } from "./export-format.ts";
import { changeWrites, tablesOverItemLimit } from "./restore-changes.ts";
import { advance, rowsMatch } from "./restore-check-scan.ts";
import type { Env } from "./restore-check-scan.ts";
import { checkedTables, readManifest } from "./restore-check.ts";
import { RestoreRefused, restoreRefusalOf } from "./restore-refusal.ts";
import type { RefusalDetail } from "./restore-refusal.ts";
import { partSource, readRestoreDirectory } from "./restore-source.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit, steppedUnit } from "./restore-unit.ts";
import type { UnitFence } from "./restore-unit.ts";
import type { ZipSource } from "./zip-read.ts";

export interface OpenedZip {
  readonly rowLimit: number;
  readonly source: ZipSource;
  readonly releaseFor: (migration: string | null) => Promise<Release>;
}

async function readRelease(
  source: Readonly<ZipSource>,
  entryLimit: number,
  migration: string | null,
): Promise<Release> {
  const directory = await readRestoreDirectory(source, entryLimit);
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

export function openedZip(
  { files, config }: Pick<JobPorts, "files" | "config">,
  run: Readonly<RestoreRow>,
): OpenedZip {
  const source = partSource(files, run);
  let held: { readonly migration: string | null; readonly release: KeptPromise<Release> } | null =
    null;

  return {
    source,
    rowLimit: config.restoreRowLimit,
    releaseFor: (migration) => {
      if (held?.migration !== migration) {
        held = {
          migration,
          release: keptUntilRejected(() =>
            readRelease(source, config.restoreEntryLimit, migration),
          ),
        };
      }

      return held.release.get();
    },
  };
}

async function environment(
  { source, releaseFor, rowLimit }: OpenedZip,
  migration: string | null,
): Promise<Env> {
  const release = await releaseFor(migration);

  return { source, rowLimit, ...release, layout: checkedTables(release) };
}

function refusedUnit(
  db: JobPorts["db"],
  run: Readonly<RestoreRow>,
  { code, message }: Readonly<RefusalDetail>,
  cause: unknown,
): JobOutcome {
  logFailure(
    "restore-check-refused",
    { restoreId: run.id, failure: code, message: loggable(message) },
    cause,
  );

  return endedUnit(db, run, { move: "refuse", failure: code });
}

export interface UnitInput {
  readonly zip: OpenedZip;
  readonly migration: string | null;
  readonly fence: UnitFence;
}

type VerifiedRelease =
  | { readonly kind: "current"; readonly release: Release }
  | { readonly kind: "refused"; readonly outcome: JobOutcome };

export async function verifiedRelease(
  db: JobPorts["db"],
  run: Readonly<RestoreRow>,
  { zip, migration }: Readonly<Pick<UnitInput, "zip" | "migration">>,
): Promise<VerifiedRelease> {
  try {
    return { kind: "current", release: await zip.releaseFor(migration) };
  } catch (error) {
    const refusal = restoreRefusalOf(error);

    if (refusal?.code !== "other-release" && refusal?.code !== "other-build") throw error;

    return { kind: "refused", outcome: refusedUnit(db, run, refusal, error) };
  }
}

export async function checkUnit(
  db: JobPorts["db"],
  run: Readonly<RestoreRow>,
  { zip, migration }: Readonly<Pick<UnitInput, "zip" | "migration">>,
): Promise<JobOutcome> {
  try {
    const cursor = CheckCursorSchema.parse(JSON.parse(run.cursor));
    const env = await environment(zip, migration);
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
