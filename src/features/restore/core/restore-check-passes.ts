import { RESTORE_RESCAN_ENTRIES } from "../../../core/contract/restore-check-contract.ts";
import type { ReplacedCheckState } from "../../../core/contract/restore-check-contract.ts";
import { RESTORE_CHECK_BYTES } from "../../../core/contract/restore-contract.ts";
import { bytesAt, entrySpan } from "../../export/core/zip-read.ts";
import type { ZipEntry, ZipSource } from "../../export/core/zip-read.ts";
import { replacedCheck } from "./restore-check-replaced.ts";
import type { ReplacedCheck } from "./restore-check-replaced.ts";
import type { Env } from "./restore-check-scan.ts";
import { completeLines, parsedRow } from "./restore-lines.ts";
import { PagesSpent, replacedLookup } from "./restore-replaced.ts";
import type { Release } from "./restore-source.ts";

export function replacedCheckOf(
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  held: ReplacedCheckState | undefined,
): ReplacedCheck | null {
  const lookup = replacedLookup(source, release);

  return lookup === null ? null : replacedCheck(lookup, held);
}

async function stoppedAt(
  check: ReplacedCheck,
  lines: ReadonlyArray<Uint8Array>,
  window: Uint8Array,
): Promise<number | null> {
  for (const line of lines) {
    const row = parsedRow(line);

    if (row === null) throw new Error("A record line is no longer a record");

    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the lines are read in order, and a line whose page lookup passes the unit's page limit ends the unit before it.
      await check.rescanned(row);
    } catch (error) {
      if (!(error instanceof PagesSpent)) throw error;

      return line.byteOffset - window.byteOffset;
    }
  }

  return null;
}

async function rescannedWindow(
  env: Readonly<Env>,
  entries: Readonly<ReadonlyMap<string, ZipEntry>>,
  check: ReplacedCheck,
  { file, offset }: Readonly<{ file: number; offset: number }>,
): Promise<number | null> {
  const name = env.manifest.tables["ai_tasks"]?.files[file];

  if (name === undefined) {
    check.passEnded();

    return 0;
  }

  const entry = entries.get(`${env.directory.root}/${name}`);

  if (entry === undefined) throw new Error("A record file of the zip is missing");

  if (offset >= entry.size) {
    check.rescannedTo({ file: file + 1, offset: 0 });

    return 0;
  }

  const length = Math.min(RESTORE_CHECK_BYTES, entry.size - offset);
  const start = (await entrySpan(env.source, entry)).start + offset;
  const window = await bytesAt(env.source, start, length);
  const { lines, consumed } = completeLines(window, {
    final: offset + length >= entry.size,
    limit: Number.POSITIVE_INFINITY,
    bytes: Number.POSITIVE_INFINITY,
  });
  const stopped = await stoppedAt(check, lines, window);

  if (stopped !== null) {
    check.rescannedTo({ file, offset: offset + stopped });

    return null;
  }

  check.rescannedTo(
    offset + consumed >= entry.size
      ? { file: file + 1, offset: 0 }
      : { file, offset: offset + consumed },
  );

  return length;
}

export async function rescanned(env: Readonly<Env>, check: ReplacedCheck): Promise<boolean> {
  const entries = new Map(env.directory.entries.map((entry) => [entry.name, entry]));
  let read = 0;
  let windows = 0;

  for (let at = check.rescan; at !== null; at = check.rescan) {
    if (read >= RESTORE_CHECK_BYTES || windows >= RESTORE_RESCAN_ENTRIES) return false;

    // oxlint-disable-next-line eslint/no-await-in-loop -- each window starts where the one before it ended.
    const length = await rescannedWindow(env, entries, check, at);

    if (length === null) return false;

    read += length;
    windows += 1;
  }

  return true;
}
