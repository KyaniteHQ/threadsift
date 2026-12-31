import { z } from "zod";

import { CanonicalNumberSchema } from "../../../core/contract/canonical-number.ts";
import { REFUSED_ITEMS_SHOWN } from "../../../core/contract/export-contract.ts";
import type { RefusedRecords, TitledItemsSchema } from "../../../core/contract/export-contract.ts";
import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { titledItems } from "../../item/core/digest-reads.ts";
import type { RecordRow } from "./export-records.ts";
import { lineVerdict, tableSpec } from "./restore-registry.ts";
import { fitsRecord } from "./restore-row-size.ts";

const NEWLINE_BYTES = 1;

const ITEMS = "items";

const ItemIds = z.array(CanonicalNumberSchema).length(1);

interface Limits {
  readonly table: string;
  readonly pass: number | null;
  readonly rowLimit: number;
  readonly key?: string;
}

function restorable(
  { table, pass, rowLimit, key }: Limits,
  row: RecordRow | null,
  line: Uint8Array,
): boolean {
  const spec = tableSpec(table);

  return (
    spec !== undefined &&
    line.length - NEWLINE_BYTES <= RESTORE_LINE_BYTES &&
    (row === null || lineVerdict(spec, row) === "valid") &&
    fitsRecord(spec, { row, bytes: line.length - NEWLINE_BYTES, pass, limit: rowLimit, key })
  );
}

export function refusedRecord(
  limits: Limits,
  row: RecordRow | null,
  line: Uint8Array,
): RefusedRecords | null {
  if (restorable(limits, row, line)) return null;
  const { table } = limits;
  if (row === null) return { count: 1, itemIds: [] };

  const itemIds = ItemIds.safeParse([row[table === ITEMS ? "id" : "item_id"]]);

  return { count: 1, itemIds: itemIds.success ? itemIds.data : [] };
}

export function shownItemIds(
  before: ReadonlyArray<number>,
  more: ReadonlyArray<number>,
): ReadonlyArray<number> {
  return [...new Set([...before, ...more])].slice(0, REFUSED_ITEMS_SHOWN);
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
        itemIds: shownItemIds(
          before.itemIds,
          found.flatMap(({ itemIds }) => itemIds),
        ),
      };
}

export function namedItems(
  db: Database,
  itemIds: ReadonlyArray<number>,
): Promise<z.output<typeof TitledItemsSchema>> {
  return itemIds.length === 0 ? Promise.resolve([]) : titledItems(db, itemIds);
}
