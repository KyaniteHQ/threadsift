import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { expectTwoLines } from "./grid-covers.ts";

export const VIEWPORTS = [
  { width: 360, compact: 1, comfortable: 1, bands: "phone narrow medium wide full" },
  { width: 479, compact: 1, comfortable: 1, bands: "phone narrow medium wide full" },
  { width: 480, compact: 2, comfortable: 2, bands: "narrow medium wide full" },
  { width: 600, compact: 2, comfortable: 2, bands: "narrow medium wide full" },
  { width: 759, compact: 2, comfortable: 2, bands: "narrow medium wide full" },
  { width: 760, compact: 3, comfortable: 2, bands: "medium wide full" },
  { width: 1080, compact: 3, comfortable: 2, bands: "wide full" },
  { width: 1439, compact: 3, comfortable: 2, bands: "wide full" },
  { width: 1440, compact: 4, comfortable: 3, bands: "full" },
  { width: 1680, compact: 4, comfortable: 3, bands: "full" },
];

export async function measureRowEdges(
  page: Page,
  fixture: Readonly<{
    illustrated: number;
    short: number;
    failed: number;
    columns: number;
    gutter: number;
    pictures: boolean;
    title: string;
  }>,
) {
  const cards = await page.locator("article.it").evaluateAll((items) =>
    items.map((item) => {
      const cell = item.parentElement;
      const title = item.querySelector(".it-title");
      const byline = item.querySelector(".it-byline");
      const strip = item.querySelector(".it-strip");
      if (!cell || !title || !byline || !strip) throw new Error("Missing card content");
      const picture = item.querySelector(".it-media")?.getBoundingClientRect();
      const status = item.querySelector(".it-fail")?.getBoundingClientRect();
      const bounds = item.getBoundingClientRect();
      const inset = getComputedStyle(item);
      const footer = byline.getBoundingClientRect().bottom;
      return {
        id: Number(item.dataset["key"]),
        borders: [
          inset.borderTopWidth,
          inset.borderRightWidth,
          inset.borderBottomWidth,
          inset.borderLeftWidth,
        ],
        top: cell.getBoundingClientRect().top,
        cellBottom: cell.getBoundingClientRect().bottom,
        bottom: bounds.bottom,
        left: bounds.left,
        right: bounds.right,
        innerBottom:
          bounds.bottom -
          Number(inset.paddingBottom.replace("px", "")) -
          Number(inset.borderBottomWidth.replace("px", "")),
        title: title.getBoundingClientRect().top,
        margin: Number(getComputedStyle(title).marginTop.replace("px", "")),
        strip: strip.getBoundingClientRect().bottom,
        pictureBottom: picture?.bottom ?? 0,
        pictureHeight: picture?.height ?? 0,
        footer,
        textBottom: Math.max(
          ...Array.from(byline.children, (child) => child.getBoundingClientRect().bottom),
        ),
        statusHeight: status?.height ?? 0,
        statusTop: status?.top,
      };
    }),
  );
  const illustrated = cards.find((card) => card.id === fixture.illustrated);
  const short = cards.find((card) => card.id === fixture.short);
  const failed = cards.find((card) => card.id === fixture.failed);
  if (!illustrated || !short || !failed) throw new Error("Missing Grid fixture");
  if (fixture.columns >= 2) assert.equal(short.top, illustrated.top);
  if (fixture.columns >= 3) assert.equal(failed.top, illustrated.top);
  const { hairline, borders } = await page.locator(".items").evaluate((list) => {
    const css = getComputedStyle(list);
    return {
      hairline: css.getPropertyValue("--hw").trim(),
      borders: [
        css.borderTopWidth,
        css.borderRightWidth,
        css.borderBottomWidth,
        css.borderLeftWidth,
      ],
    };
  });
  const shared = fixture.gutter === 0;
  assert.deepEqual(
    borders,
    shared ? [hairline, "0px", "0px", hairline] : ["0px", "0px", "0px", "0px"],
  );
  const cardBorders = shared
    ? ["0px", hairline, hairline, "0px"]
    : [hairline, hairline, hairline, hairline];
  for (const card of cards) {
    assert.deepEqual(card.borders, cardBorders);
    if (fixture.pictures) assert.ok(card.pictureHeight > 0);
    else assert.equal(card.pictureHeight, 0);
  }
  assert.ok(failed.statusHeight > 0);
  const rows = Map.groupBy(cards, (card) => card.top);
  const firstRow = rows.values().next().value ?? [];
  assert.equal(firstRow.length, fixture.columns);
  let previousBottom: number | undefined;
  const gaps: Array<number> = [];
  for (const row of rows.values()) {
    const rowBottom = Math.max(...row.map((card) => card.cellBottom));
    if (previousBottom !== undefined) assert.equal(row[0]?.top, previousBottom + fixture.gutter);
    previousBottom = rowBottom;
    for (const [index, card] of row.entries()) {
      const previous = row[index - 1];
      if (previous) assert.equal(card.left - previous.right, fixture.gutter);
    }
    const pictureBottom = Math.max(...row.map((card) => card.pictureBottom));
    const statusHeight = Math.max(...row.map((card) => card.statusHeight));
    gaps.push(...row.map((card) => Math.abs(rowBottom - card.bottom)));
    for (const card of row) {
      assert.ok(card.title >= pictureBottom);
      if (!fixture.pictures) assert.equal(card.title - card.strip, card.margin);
      assert.equal(card.footer, card.innerBottom - statusHeight);
      assert.equal(card.textBottom, card.footer);
      if (card.statusTop !== undefined) assert.equal(card.statusTop, card.footer);
    }
    assert.equal(new Set(row.map((card) => card.title)).size, 1);
    assert.equal(new Set(row.map((card) => card.footer)).size, 1);
  }
  const gap = Math.max(...gaps);
  assert.equal(gap, 0);
  const heading = page.locator(".it-title").filter({ hasText: fixture.title });
  await expectTwoLines(heading);
  return { rows: rows.size, gap, columns: firstRow.length };
}
