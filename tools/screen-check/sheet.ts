import { readFileSync } from "node:fs";

import type { Browser } from "@playwright/test";

import { bestEffort } from "../../src/core/kernel/failure-log.ts";

const SHEET_MS = 60_000;

export interface Tile {
  readonly label: string;
  readonly file: string;
}

export async function sheetOf(
  browser: Browser,
  tiles: ReadonlyArray<Tile>,
  out: string,
  columns: number,
): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 100 } });
  const pictures = tiles
    .map(
      ({ label, file }) =>
        `<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${readFileSync(file).toString("base64")}"></figure>`,
    )
    .join("");

  const overdue = setTimeout(() => {
    void bestEffort({ event: "sheet-not-closed", fields: {} }, () => page.close());
  }, SHEET_MS);

  await page.setContent(
    `<style>html{scrollbar-width:none}body{margin:0;display:grid;grid-template-columns:repeat(${String(columns)},1fr);gap:12px;align-items:start;background:#888;font:16px sans-serif}figure{margin:0}img{display:block;width:100%}</style>${pictures}`,
  );
  await page.screenshot({ path: out, fullPage: true });
  clearTimeout(overdue);
  await page.close();
}
