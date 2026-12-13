import { OBJECT_ROWS, PRIVATE_ROWS, SEEN_CHUNK_IDS } from "./export-chunks.ts";
import { marksOf } from "./export-record-line.ts";
import { carriedColumn, countsOf } from "./export-records.ts";
import type { RecordRow, TablePage } from "./export-records.ts";

const ORDINARY_ROWS = PRIVATE_ROWS - 8 * (SEEN_CHUNK_IDS + OBJECT_ROWS);

function privateRowsOf(table: string, row: RecordRow): number {
  if (table === "digests") return 3;

  return table === "items" && marksOf(row) > 0 ? 1 : 0;
}

function prefixOf(table: string, page: Readonly<TablePage>, count: number): TablePage {
  const rows = page.rows.slice(0, count);
  const column = carriedColumn(table);
  const parents = new Set(rows.map((row) => (column === undefined ? null : row[column])));
  const carried = page.carried?.rows.filter((row) => parents.has(row["id"] ?? null)) ?? [];

  return {
    ...countsOf(rows),
    rows,
    rowids: page.rowids.slice(0, count),
    carried: page.carried === null ? null : { ...page.carried, rows: carried },
    last: page.rowids[count - 1] ?? page.last,
    done: false,
  };
}

export interface PrivatePage {
  readonly page: TablePage;
  readonly rows: number;
  readonly full: boolean;
}

export function privatePage(table: string, page: Readonly<TablePage>, spent: number): PrivatePage {
  let rows = spent;
  let count = 0;

  for (const row of page.rows) {
    const next = rows + privateRowsOf(table, row);

    if (next > ORDINARY_ROWS && rows > 0) break;

    rows = next;
    count += 1;
  }

  return count === page.rows.length
    ? { page, rows, full: false }
    : { page: prefixOf(table, page, count), rows, full: true };
}
