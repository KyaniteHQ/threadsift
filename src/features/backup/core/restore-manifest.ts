import { sql } from "drizzle-orm";
import { z } from "zod";

import { restoreFilesPrefix, restorePartKey } from "../../../core/contract/file-keys.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import { restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { listedKeys } from "../../../core/stored-files/file-pages.ts";

type Upload = Readonly<Pick<RestoreRow, "id" | "parts" | "partManifest">>;

const Selection = z.record(
  z.string().regex(/^[1-9][0-9]{0,9}$/u),
  z.string().regex(/^[0-9a-f]{32}$/u),
);

export function selectedParts(run: Upload): ReadonlyMap<number, string> {
  const versions = run.partManifest === null ? null : Selection.parse(JSON.parse(run.partManifest));
  const parts = new Map<number, string>();

  for (let part = 1; part <= run.parts; part += 1) {
    const version = versions?.[String(part)];

    if (versions === null || version !== undefined) {
      parts.set(part, restorePartKey(run.id, part, version));
    }
  }

  return parts;
}

export function sameUpload(run: Readonly<RestoreRow>) {
  return sql`${restoreRuns.id} = ${run.id} and ${restoreRuns.createdAt} = ${run.createdAt}
    and ${restoreRuns.state} = 'uploading' and ${restoreRuns.partManifest} is ${run.partManifest}`;
}

export async function receivedParts(
  files: Pick<FileStore, "list">,
  run: Readonly<Pick<RestoreRow, "id" | "parts" | "partManifest">>,
): Promise<ReadonlyArray<number>> {
  const keys = new Set(await listedKeys(files, restoreFilesPrefix(run.id)));

  return Array.from(selectedParts(run)).flatMap(([part, key]) => (keys.has(key) ? [part] : []));
}
