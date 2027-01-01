import {
  MAX_ARTICLE_DEPTH,
  MAX_ARTICLE_MISSING_CELLS,
  MAX_ARTICLE_TABLE_REREADS,
} from "../contract/limits.ts";
import { PageUnreadable } from "./page-unreadable.ts";

export interface StructureLimits {
  readonly totalDepth: number;
  readonly images: number;
}

export const NO_STRUCTURE_LIMITS: StructureLimits = {
  totalDepth: Number.POSITIVE_INFINITY,
  images: Number.POSITIVE_INFINITY,
};

interface TableSize {
  readonly rows: number;
  readonly cells: number;
  readonly widest: number;
}

const NO_ROWS: TableSize = { rows: 0, cells: 0, widest: 0 };

export function checkPageStructure(document: Document, limits: StructureLimits): void {
  let images = 0;
  let totalDepth = 0;

  function visit(parent: Document | Element, depth: number): void {
    for (
      let element = parent.firstElementChild;
      element !== null;
      element = element.nextElementSibling
    ) {
      totalDepth += depth;
      if (element.localName.toLowerCase() === "img") images += 1;

      if (depth > MAX_ARTICLE_DEPTH || totalDepth > limits.totalDepth || images > limits.images) {
        throw new PageUnreadable();
      }

      visit(element, depth + 1);
    }
  }

  visit(document, 1);
}

export function checkNestedTables(document: Document, htmlLength: number): void {
  let reread = 0;

  for (const table of document.querySelectorAll("table table")) {
    reread += table.innerHTML.length;

    if (reread > htmlLength * MAX_ARTICLE_TABLE_REREADS) throw new PageUnreadable();
  }
}

export function checkUnevenTables(document: Document): void {
  const sizes = new Map<Element, TableSize>();

  for (const row of document.querySelectorAll("tr")) {
    const table = row.closest("table");

    if (table === null) continue;

    const { rows, cells, widest } = sizes.get(table) ?? NO_ROWS;
    const width = row.childElementCount;

    sizes.set(table, {
      rows: rows + 1,
      cells: cells + width,
      widest: Math.max(widest, width),
    });
  }

  const missing = [...sizes.values()].reduce(
    (sum, { rows, cells, widest }) => sum + rows * widest - cells,
    0,
  );

  if (missing > MAX_ARTICLE_MISSING_CELLS) throw new PageUnreadable();
}
