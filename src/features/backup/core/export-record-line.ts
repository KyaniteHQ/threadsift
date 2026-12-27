import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import {
  OPEN_WORK_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
  openOperationsCell,
} from "../../../core/contract/open-work.ts";
import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import { isStoredPage } from "../../item/core/captured-page.ts";
import type { RecordRow } from "./export-records.ts";
import { capturesItsItem } from "./restore-rules.ts";

const NEWLINE_BYTES = 1;

const OpenWorkCell = z.string().transform(openOperationsCell);

const PendingPageCell = z.string().refine((stored) => isStoredPage(stored));

export class ExportRecordRefused extends Error {
  readonly itemId: number | null;

  constructor(row: RecordRow, cause: string) {
    super(cause);
    const id = z.number().safeParse(row["id"]);
    this.itemId = id.success ? id.data : null;
  }
}

function optionalCell(row: RecordRow, name: string, cell: string | number): string | number {
  if (name === OPEN_WORK_FIELD) return OpenWorkCell.parse(cell);

  if (name === PENDING_PAGE_FIELD && !PendingPageCell.safeParse(cell).success) {
    throw new ExportRecordRefused(row, "the captured page is not a page Restore reads");
  }

  if (name === PENDING_PAGE_ADDRESS_FIELD && capturesItsItem(row) !== true) {
    throw new ExportRecordRefused(
      row,
      "the captured page does not match the link of its Item, or a link of the Item is over the byte limit",
    );
  }

  return cell;
}

export function recordOf(row: RecordRow, optional: ReadonlyArray<string>) {
  const record: Record<string, string | number | null> = {};

  for (const name of Object.keys(row)) {
    const cell = row[name] ?? null;

    if (!optional.includes(name)) record[name] = cell;
    else if (cell !== null) record[name] = optionalCell(row, name, cell);
  }

  if (
    PENDING_PAGE_FIELD in record &&
    utf8Length(JSON.stringify(record)) + NEWLINE_BYTES > RESTORE_LINE_BYTES
  ) {
    throw new ExportRecordRefused(row, "the record with its captured page is too large");
  }

  return record;
}
