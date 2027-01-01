const MAX_TABLE_COLUMNS = 1000;
const MAX_ADDED_CELLS = 10_000;

type Span = "colspan" | "rowspan";

interface Row {
  readonly owner: Element | null;
  readonly group: Element | null;
  readonly cells: Array<Element>;
}

interface PlacedCell {
  readonly cell: Element;
  readonly column: number;
}

function spansOf(cell: Element, name: Span): ReadonlyArray<Attr> {
  return [...cell.attributes].filter((attribute) => attribute.name.toLowerCase() === name);
}

function spanOf(cell: Element, name: Span): number {
  const { value = "" } = spansOf(cell, name)[0] ?? {};
  const digits = /^\s*\+?(?<digits>\d+)/u.exec(value)?.groups?.["digits"];

  return digits === undefined ? 1 : Number(digits);
}

function rowsOf(table: Element): ReadonlyArray<Row> {
  const rows: Array<Row> = [];

  for (const element of table.querySelectorAll("tr, td, th")) {
    if (element.closest("table") !== table) continue;

    const owner = element.closest("tr, table");
    const group = element.closest("thead, tbody, tfoot, table");
    const isRow = owner === element;
    const last = rows.at(-1);

    if (isRow || last === undefined || last.owner !== owner) {
      rows.push({ owner, group, cells: isRow ? [] : [element] });
    } else {
      last.cells.push(element);
    }
  }

  return rows;
}

function placedRow(
  cells: ReadonlyArray<Element>,
  at: number,
  heldUntil: Array<number | undefined>,
): ReadonlyArray<PlacedCell> {
  let free = 0;

  return cells.map((cell) => {
    while ((heldUntil[free] ?? 0) > at) free += 1;

    const column = free;
    const height = spanOf(cell, "rowspan");
    const until = height === 0 ? Infinity : at + height;

    free += Math.min(Math.max(spanOf(cell, "colspan"), 1), MAX_TABLE_COLUMNS);

    if (until > at + 1 && column <= MAX_TABLE_COLUMNS) {
      for (let held = column; held < free; held += 1) {
        heldUntil[held] = Math.max(heldUntil[held] ?? 0, until);
      }
    }

    return { cell, column };
  });
}

function placedRows(table: Element): ReadonlyArray<ReadonlyArray<PlacedCell>> {
  let current: Element | null = null;
  let heldUntil: Array<number | undefined> = [];

  return rowsOf(table).map(({ group, cells }, at) => {
    if (group !== current) heldUntil = [];
    current = group;

    return placedRow(cells, at, heldUntil);
  });
}

export function fillTableSpans(document: Document): void {
  let left = MAX_ADDED_CELLS;

  for (const table of document.querySelectorAll("table")) {
    const rows = placedRows(table);
    const starts = new Set(rows.flatMap((row) => row.map(({ column }) => column)));
    const columns = [...starts].toSorted((one, other) => one - other);
    const places = new Map(columns.map((column, place) => [column, place]));

    const gaps = rows.flatMap((row) =>
      row.map(({ cell, column }, at) => {
        const before = row[at - 1];
        const from = before === undefined ? 0 : (places.get(before.column) ?? 0) + 1;

        return { cell, missing: (places.get(column) ?? 0) - from };
      }),
    );

    const added = gaps.reduce((sum, { missing }) => sum + missing, 0);

    if ((columns.at(-1) ?? 0) > MAX_TABLE_COLUMNS || added > left) continue;

    left -= added;

    for (const { cell, missing } of gaps) {
      for (const { name } of [...spansOf(cell, "colspan"), ...spansOf(cell, "rowspan")]) {
        cell.removeAttribute(name);
      }

      cell.before(...Array.from({ length: missing }, () => document.createElement("td")));
    }
  }
}
