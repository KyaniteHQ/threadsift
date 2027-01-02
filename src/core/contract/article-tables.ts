const MAX_TABLE_COLUMNS = 1000;
const MAX_ADDED_CELLS = 10_000;

const ROW_END = "\u2029";
const CODE = "pre, code";
const ONE_LINE = "table, a, b, strong, em, i, h1, h2, h3, h4, h5, h6";
const TABLE_PARTS = "caption, colgroup, col, thead, tbody, tfoot, tr, td, th";
const EQUATIONS = ".ltx_equation, .ltx_eqn_table, .numblk";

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

export function unwrapTableForms(document: Document): void {
  for (const form of document.querySelectorAll("table form")) {
    if (form.parentElement?.matches("table, thead, tbody, tfoot, tr") === true) {
      while (form.firstChild !== null) form.before(form.firstChild);

      form.remove();
    }
  }
}

export function fillTableSpans(document: Document): void {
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

export function markRowEnds(document: Document): void {
  for (const table of document.querySelectorAll("table")) {
    if (table.closest(CODE) !== null || table.querySelector(CODE) !== null) continue;

    const rows = rowsOf(table);

    if (rows.some(({ cells }) => cells.length > 1 || cells[0]?.matches("th") === true)) continue;

    rows.find(({ cells }) => cells.length > 0)?.cells[0]?.prepend(ROW_END);

    for (const { cells } of rows) cells[0]?.append(ROW_END);
  }
}

function endRows(document: Document): boolean {
  const walker = document.createTreeWalker(document.body, 4);
  const ends: Array<Element> = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;

    if (parent !== null && node.textContent?.includes(ROW_END) === true && ends.at(-1) !== parent) {
      ends.push(parent);
    }
  }

  for (const parent of ends) {
    const isCode = parent.closest(CODE) !== null;
    const isOneLine = parent.closest(ONE_LINE) !== null;

    const marked = [...parent.childNodes].filter(
      (node) => node.nodeType === node.TEXT_NODE && node.textContent?.includes(ROW_END) === true,
    );

    for (const node of marked) {
      const [first = "", ...rest] = (node.textContent ?? "").split(ROW_END);

      if (isCode || isOneLine) {
        node.textContent = [first, ...rest].join(isCode ? "\n" : " ");
        continue;
      }

      node.before(first, ...rest.flatMap((words) => [document.createElement("p"), words]));
      node.remove();
    }
  }

  return ends.length > 0;
}

function movedInto(target: Element, source: Element): void {
  while (source.firstChild !== null) target.append(source.firstChild);
}

function wordsOutsideCells(table: Element): ReadonlyArray<ChildNode> {
  const holders = [...table.querySelectorAll("thead, tbody, tfoot, tr")].filter(
    (part) => part.closest("table") === table,
  );

  return [table, ...holders].flatMap((holder) => {
    const parts = new Set<ChildNode>(
      [...holder.children].filter((child) => child.matches(TABLE_PARTS)),
    );

    return [...holder.childNodes].filter((node) => !parts.has(node));
  });
}

export function unwrapLayoutTables(document: Document): boolean {
  const hasRowEnds = endRows(document);

  const layouts = [...document.querySelectorAll("table")].filter(
    (table) =>
      table.querySelector("table") !== null &&
      !table.matches(EQUATIONS) &&
      table.closest(CODE) === null,
  );

  for (const table of layouts) {
    const caption = [...table.children].find((child) => child.matches("caption"));
    const lines = rowsOf(table).map(({ cells }) => {
      const line = document.createElement("div");

      for (const cell of cells) {
        line.append(" ");
        movedInto(line, cell);
      }

      return line;
    });

    for (const node of wordsOutsideCells(table)) table.before(node);

    if (caption !== undefined) {
      const line = document.createElement("div");

      movedInto(line, caption);
      table.before(line);
    }

    for (const line of lines) table.before(line);

    table.remove();
  }

  return hasRowEnds || layouts.length > 0;
}
