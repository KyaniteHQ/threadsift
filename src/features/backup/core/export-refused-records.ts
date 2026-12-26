import { z } from "zod";

import { CanonicalNumberSchema } from "../../../core/contract/canonical-number.ts";
import { REFUSED_ITEMS_SHOWN } from "../../../core/contract/export-contract.ts";
import type { RefusedRecords } from "../../../core/contract/export-contract.ts";
import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import type { RecordRow } from "./export-records.ts";
import { lineVerdict, tableSpec } from "./restore-registry.ts";

const NEWLINE_BYTES = 1;

const ITEMS = "items";

const ItemIds = z.array(CanonicalNumberSchema).length(1);

function restorable(table: string, row: RecordRow, line: Readonly<Uint8Array>): boolean {
  const spec = tableSpec(table);

  return (
    spec !== undefined &&
    line.length - NEWLINE_BYTES <= RESTORE_LINE_BYTES &&
    lineVerdict(spec, row) === "valid"
  );
}

export function refusedRecord(
  table: string,
  row: RecordRow,
  line: Readonly<Uint8Array>,
): RefusedRecords | null {
  if (restorable(table, row, line)) return null;

  const itemIds = ItemIds.safeParse([row[table === ITEMS ? "id" : "item_id"]]);

  return { count: 1, itemIds: itemIds.success ? itemIds.data : [] };
}

export function withRefused(
  before: RefusedRecords,
  more: ReadonlyArray<RefusedRecords | null>,
): RefusedRecords {
  const found = more.filter((records) => records !== null);

  return found.length === 0
    ? before
    : {
        count: found.reduce((count, records) => count + records.count, before.count),
        itemIds: [
          ...new Set([...before.itemIds, ...found.flatMap(({ itemIds }) => itemIds)]),
        ].slice(0, REFUSED_ITEMS_SHOWN),
      };
}
