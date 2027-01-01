const MAX_TABLE_COLUMNS = 1000;
const MAX_ADDED_CELLS = 10_000;

const EN_SPACE = "\u2002";

const BLOCKS =
  "blockquote, div, dl, figure, h1, h2, h3, h4, h5, h6, hr, ol, p, pre, section, table, ul";

const CODE =
  'pre, code, .highlight, .highlight-source, .syntaxhighlighter, .wp-block-code, .wp-block-syntaxhighlighter-code, .code-block, div[class*="language-"], div[class*="prismjs"]';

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

function placedRows(rows: ReadonlyArray<Row>): ReadonlyArray<ReadonlyArray<PlacedCell>> {
  let current: Element | null = null;
  let heldUntil: Array<number | undefined> = [];

  return rows.map(({ group, cells }, at) => {
    if (group !== current) heldUntil = [];
    current = group;

    return placedRow(cells, at, heldUntil);
  });
}

function hasSpan(rows: ReadonlyArray<Row>): boolean {
  return rows.some(({ cells }) =>
    cells.some((cell) => spansOf(cell, "colspan").length + spansOf(cell, "rowspan").length > 0),
  );
}

function unwrapTableForms(document: Document): void {
  for (const form of document.querySelectorAll("table form")) {
    if (form.parentElement?.matches("table, thead, tbody, tfoot, tr") === true) {
      while (form.firstChild !== null) form.before(form.firstChild);

      form.remove();
    }
  }
}

function isDataTable(rows: ReadonlyArray<Row>): boolean {
  const cells = rows.flatMap((row) => row.cells);
  const filled = cells.filter((cell) => (cell.textContent ?? "").trim() !== "");

  return (
    filled.length > 1 &&
    (rows.some((row) => row.cells.length > 1) || cells.some((cell) => cell.matches("th")))
  );
}

function joinCellLines(cells: ReadonlyArray<Element>): void {
  for (const line of cells.flatMap((cell) => [...cell.querySelectorAll("br")])) {
    if (line.closest(CODE) === null) line.replaceWith(" ");
  }
}

function separateCells(cells: ReadonlyArray<Element>): void {
  for (const [at, cell] of cells.entries()) {
    const following = cells[at + 1];

    if (
      following !== undefined &&
      [cell, following].every((next) => next.querySelector(BLOCKS) === null)
    ) {
      cell.append(EN_SPACE);
    }
  }
}

function spaceCells(document: Document): void {
  for (const table of document.querySelectorAll("table")) {
    if (table.closest(CODE) !== null) continue;

    const rows = rowsOf(table);
    const cells = rows.flatMap((row) => row.cells);

    if (table.querySelector("table") === null && isDataTable(rows)) joinCellLines(cells);
    else separateCells(cells);
  }
}

function fillTableSpans(document: Document): void {
  let left = MAX_ADDED_CELLS;

  for (const table of document.querySelectorAll("table")) {
    const found = rowsOf(table);

    if (!hasSpan(found)) continue;

    const rows = placedRows(found);
    const placed = rows.flat();
    const columns = [...new Set(placed.map(({ column }) => column))].toSorted((a, b) => a - b);
    const places = new Map(columns.map((column, place) => [column, place]));
    const added = columns.length * rows.length - placed.length;

    if ((columns.at(-1) ?? 0) > MAX_TABLE_COLUMNS || added > left) continue;

    left -= added;

    for (const row of rows) {
      let next = 0;

      for (const { cell, column } of row) {
        const place = places.get(column) ?? next;

        for (const { name } of [...spansOf(cell, "colspan"), ...spansOf(cell, "rowspan")]) {
          cell.removeAttribute(name);
        }

        cell.before(...Array.from({ length: place - next }, () => document.createElement("td")));
        next = place + 1;
      }
    }
  }
}

export function readableTables(document: Document): void {
  unwrapTableForms(document);
  spaceCells(document);
  fillTableSpans(document);
}
