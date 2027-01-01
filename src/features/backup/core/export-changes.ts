import { gt, sql } from "drizzle-orm";

import { EXPORT_CHANGE_PASSES } from "../../../core/contract/export-contract.ts";
import type {
  ChangesTally,
  RefusedRecords,
  StoredFiles,
  Unfinished,
} from "../../../core/contract/export-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryChanges } from "../../../core/schema/schema.ts";
import { filesStage, notesStage } from "./export-change-files.ts";
import { recordsStage } from "./export-change-records.ts";
import { changeWriter } from "./export-change-slice.ts";
import type { ChangeSlice, SliceSpent } from "./export-change-slice.ts";
import { manifestFile } from "./export-format.ts";
import type { Manifested } from "./export-format.ts";
import { newestNotesFile } from "./export-newest-notes.ts";
import { unfinishedItems } from "./export-pages.ts";
import type { ZipFile } from "./zip.ts";

const FINISH_CALLS = 5;

const STAGES = { records: recordsStage, notes: notesStage, files: filesStage };

export class ExportLibraryBusy extends Error {}

interface Ended {
  readonly changes: ChangesTally;
  readonly quietAfter: number | null;
  readonly unfinished: Unfinished | null;
}

async function lastChange(slice: Readonly<ChangeSlice>, from: number): Promise<number> {
  const [found] = await slice.ports.db
    .select({ last: sql<number>`coalesce(max(${libraryChanges.seq}), ${from})` })
    .from(libraryChanges)
    .where(gt(libraryChanges.seq, from));

  return found?.last ?? from;
}

async function quiet(
  slice: Readonly<ChangeSlice>,
  changes: ChangesTally,
  { createdAt, tally }: Readonly<Manifested>,
): Promise<Ended> {
  const settled = { ...changes, records: slice.writer.records() };
  const [unfinished, manifest, guide] = await Promise.all([
    unfinishedItems(slice.ports.db),
    manifestFile(slice.ports.db, { createdAt, tally: { ...tally, changes: settled } }),
    newestNotesFile(slice, changes, createdAt),
  ]);

  return slice.writer.take(manifest, ...(guide === null ? [] : [guide]))
    ? { changes: settled, quietAfter: changes.from, unfinished }
    : { changes: settled, quietAfter: null, unfinished: null };
}

async function advanced(
  slice: Readonly<ChangeSlice>,
  changes: ChangesTally,
  manifested: Readonly<Manifested>,
): Promise<Ended> {
  const paused: Ended = { changes, quietAfter: null, unfinished: null };

  if (changes.upto !== null) {
    const staged = await STAGES[changes.stage](slice, { ...changes, upto: changes.upto });

    return staged.paused
      ? { ...paused, changes: staged.changes }
      : advanced(slice, staged.changes, manifested);
  }

  if (!slice.writer.untouched()) return paused;

  slice.writer.spend(FINISH_CALLS);

  const from = Math.max(changes.from, slice.floor);
  const upto = await lastChange(slice, from);

  if (upto === from) return quiet(slice, { ...changes, from }, manifested);
  if (changes.pass === EXPORT_CHANGE_PASSES) throw new ExportLibraryBusy();

  return advanced(
    slice,
    { ...changes, pass: changes.pass + 1, from, upto, stage: "records", table: 0, after: from },
    manifested,
  );
}

interface ChangesOfSlice extends Ended {
  readonly files: ReadonlyArray<ZipFile>;
  readonly refused: RefusedRecords;
  readonly stored: StoredFiles;
}

export async function changesOfSlice(
  ports: Readonly<Pick<Ports, "db" | "files" | "config">>,
  {
    root,
    createdAt,
    changesFrom,
    tally,
    spent,
  }: Manifested &
    Readonly<{
      root: string;
      changesFrom: number;
      spent: SliceSpent;
    }>,
): Promise<ChangesOfSlice> {
  const writer = changeWriter(root, spent, {
    records: tally.changes.records,
    rowLimit: ports.config.restoreRowLimit,
    refused: tally.refused,
    stored: tally.stored,
  });
  const ended = await advanced({ ports, writer, floor: changesFrom }, tally.changes, {
    createdAt,
    tally,
  });

  return {
    ...ended,
    changes: { ...ended.changes, records: writer.records() },
    files: writer.files(),
    refused: writer.refused(),
    stored: writer.stored(),
  };
}
