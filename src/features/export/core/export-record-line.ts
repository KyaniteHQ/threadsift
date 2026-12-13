import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { fileReferenceOf, holdsFileReference } from "../../../core/contract/file-references.ts";
import {
  OPEN_WORK_FIELD,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
  openOperationsCell,
} from "../../../core/contract/open-work.ts";
import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import { capturesItem, isStoredPage } from "../../../core/kernel/captured-page.ts";
import { unreadableDigestIn } from "../../../core/kernel/digest-stored.ts";

type Cells = Readonly<Record<string, string | number | null>>;

const NEWLINE_BYTES = 1;

const OpenWorkCell = z.string().transform(openOperationsCell);

const PendingPageCell = z.string().refine((stored) => isStoredPage(stored));

const PendingDigestCell = z.string().refine((stored) => unreadableDigestIn(stored) === null);

export class ExportRecordRefused extends Error {
  readonly itemId: number | null;

  constructor(row: Cells, cause: string) {
    super(cause);
    const id = z.number().safeParse(row["id"]);
    this.itemId = id.success ? id.data : null;
  }
}

function capturesAnItem(row: Cells): boolean {
  const address = z.string().safeParse(row[PENDING_PAGE_ADDRESS_FIELD]);
  const key = z.string().safeParse(row["normalized_url"]);
  const original = z.string().safeParse(row["original_url"]);

  return (
    address.success &&
    key.success &&
    original.success &&
    capturesItem(address.data, key.data, original.data)
  );
}

export const ITEM_MARKS = { open: 1, digest: 2, page: 4 } as const;

const MARKED_FIELDS = [
  [OPEN_WORK_FIELD, ITEM_MARKS.open],
  [PENDING_DIGEST_FIELD, ITEM_MARKS.digest],
  [PENDING_PAGE_FIELD, ITEM_MARKS.page],
] as const;

export function marksOf(row: Cells): number {
  return MARKED_FIELDS.reduce((marks, [field, mark]) => (field in row ? marks | mark : marks), 0);
}

export function storableRow(table: string, row: Cells): boolean {
  const reference = fileReferenceOf(table);

  return (
    reference === null ||
    holdsFileReference(reference, { key: row[reference.key], owner: row[reference.owner] }, true)
  );
}

export function unstorableItem(table: string, rows: ReadonlyArray<Cells>): number | null {
  const reference = fileReferenceOf(table);
  const row = rows.find((one) => !storableRow(table, one));

  return reference === null || row === undefined ? null : Number(row[reference.owner]);
}

export function recordOf(row: Cells, optional: ReadonlyArray<string>) {
  const record = Object.fromEntries(
    Object.entries(row).flatMap(([name, cell]): Array<[string, string | number | null]> => {
      if (!optional.includes(name)) return [[name, cell]];
      if (cell === null) return [];
      if (name === OPEN_WORK_FIELD) return [[name, OpenWorkCell.parse(cell)]];
      if (name === PENDING_DIGEST_FIELD) {
        return PendingDigestCell.safeParse(cell).success ? [[name, cell]] : [];
      }

      if (name === PENDING_PAGE_FIELD && !PendingPageCell.safeParse(cell).success) {
        throw new ExportRecordRefused(row, "the captured page is not a page Restore reads");
      }

      if (name === PENDING_PAGE_ADDRESS_FIELD && !capturesAnItem(row)) {
        throw new ExportRecordRefused(
          row,
          "the captured page does not match the link of its Item, or a link of the Item is over the byte limit",
        );
      }

      return [[name, cell]];
    }),
  );

  if (
    PENDING_PAGE_FIELD in record &&
    utf8Length(JSON.stringify(record)) + NEWLINE_BYTES > RESTORE_LINE_BYTES
  ) {
    throw new ExportRecordRefused(row, "the record with its captured page is too large");
  }

  return record;
}
