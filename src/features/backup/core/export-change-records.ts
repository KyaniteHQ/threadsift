import { EXPORT_PAGE_ROWS, EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import { libraryChanges } from "../../../core/schema/schema.ts";
import { BACKUP_TABLES } from "./backup-tables.ts";
import { hasRoom, within } from "./export-change-slice.ts";
import type { ChangeSlice, Pass, Staged } from "./export-change-slice.ts";
import { changedPage } from "./export-pages.ts";

const TEXT = new TextEncoder();

const RECORD_TABLES = Object.keys(BACKUP_TABLES);

async function tableRecords(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
  table: string,
): Promise<Staged> {
  let { after } = pass;

  while (hasRoom(slice, 1)) {
    slice.writer.spend(1);

    // oxlint-disable-next-line eslint/no-await-in-loop -- each page starts after the last change of the one before it.
    const page = await changedPage(
      slice.ports.db,
      table,
      { after, limit: EXPORT_PAGE_ROWS, budget: EXPORT_SLICE_BYTES - slice.writer.used() },
      pass,
    );

    for (const { key, row } of page.rows) {
      slice.writer.line(
        { pass: pass.pass, table },
        TEXT.encode(`${row === null ? key : JSON.stringify(row)}\n`),
        { row, key },
      );
    }

    if (page.done) {
      return { changes: { ...pass, table: pass.table + 1, after: pass.from }, paused: false };
    }

    after = page.last ?? after;
  }

  return { changes: { ...pass, after }, paused: true };
}

async function records(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
  changed: ReadonlyArray<string>,
): Promise<Staged> {
  const table = RECORD_TABLES[pass.table];

  if (table === undefined) {
    return { changes: { ...pass, stage: "notes", table: 0, after: 0 }, paused: false };
  }

  const read = changed.includes(table)
    ? await tableRecords(slice, pass, table)
    : { changes: { ...pass, table: pass.table + 1, after: pass.from }, paused: false };

  return read.paused ? read : records(slice, { ...read.changes, upto: pass.upto }, changed);
}

export async function recordsStage(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
): Promise<Staged> {
  if (!hasRoom(slice, 2)) return { changes: pass, paused: true };

  slice.writer.spend(1);

  const changed = await slice.ports.db
    .selectDistinct({ table: libraryChanges.tableName })
    .from(libraryChanges)
    .where(within(pass));

  return records(
    slice,
    pass,
    changed.map(({ table }) => table),
  );
}
