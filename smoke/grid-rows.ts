import { writeFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { sequence } from "../tools/readme-images/sequence.ts";
import { itemStatus, savedItem } from "./saved-item.ts";

const LONG_TITLE =
  "How to record a rehearsal in a small room and keep the quietest instruments clear when the whole ensemble plays together at the end of the piece";

export async function gridRows(page: Page): Promise<void> {
  const picture = await page.evaluate(() => document.createElement("canvas").toDataURL());
  const illustrated = await savedItem(page.request, {
    url: "https://example.com/recording",
    page: {
      title: LONG_TITLE,
      markdown: `![Rehearsal room](${picture})\n\n${Array.from({ length: 8 }, () => "Move the microphone away from the back wall and listen to a short recording before the next take.").join("\n\n")}`,
    },
  });
  await savedItem(page.request, {
    url: "https://example.com/rehearsal",
    page: { title: "Rehearsal", markdown: "Notes on recording the ensemble." },
  });
  await expect.poll(async () => (await itemStatus(page.request, illustrated)).image).not.toBeNull();
  const viewport = page.viewportSize();
  const measurements: string[] = ["style,images,width,rows,maxBottomGapPx"];
  await sequence(["library", "broadsheet", "workbench"], async (style) => {
    await sequence(["on", "off"], async (images) => {
      await page.evaluate(
        (settings) => {
          localStorage.setItem("threadsift.settings", JSON.stringify(settings));
        },
        { layout: "grid", style, font: style, images },
      );
      await page.goto("/");
      await expect(page.locator(".app").first()).toHaveAttribute("data-style", style);
      const long = page.locator(".it-title").filter({ hasText: LONG_TITLE });
      await expect(long).toBeVisible();
      await expect(page.locator(".it-title").getByText("Rehearsal", { exact: true })).toBeVisible();
      await expect(page.locator("article.it").filter({ has: long }).locator("img")).toHaveCount(
        images === "on" ? 1 : 0,
      );
      await page.evaluate(() => document.fonts.ready);
      await sequence([360, 760, 1080, 1680], async (width) => {
        const { rows, gap } = await measureRowEdges(page, width);
        measurements.push([style, images, width, rows, gap].join(","));
      });
    });
  });
  await writeFile(test.info().outputPath("grid-row-measurements.csv"), measurements.join("\n"));
  if (viewport !== null) await page.setViewportSize(viewport);
}

async function measureRowEdges(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  const cards = await page.locator("article.it").evaluateAll((items) =>
    items.map((item) => {
      const card = item.getBoundingClientRect();
      const cell = item.parentElement;
      const title = item.querySelector(".it-title");
      const footer = item.querySelector(".it-end");
      if (!cell || !title || !footer) throw new Error("Missing card cell, title or footer");
      const inset = getComputedStyle(item);
      return {
        top: cell.getBoundingClientRect().top,
        cellBottom: cell.getBoundingClientRect().bottom,
        bottom: card.bottom,
        title: title.getBoundingClientRect().top,
        footerGap:
          card.bottom -
          Number(inset.paddingBottom.replace("px", "")) -
          Number(inset.borderBottomWidth.replace("px", "")) -
          footer.getBoundingClientRect().bottom,
      };
    }),
  );
  const rows = Map.groupBy(cards, (card) => card.top);
  if (width > 360) expect(rows.size).toBeLessThan(cards.length);
  const gaps: number[] = [];
  for (const row of rows.values()) {
    const rowBottom = Math.max(...row.map((card) => card.cellBottom));
    gaps.push(...row.map((card) => Math.abs(rowBottom - card.bottom)));
    expect(new Set(row.map((card) => card.title)).size).toBe(1);
    expect(row.map((card) => card.footerGap)).toEqual(row.map(() => 0));
  }
  const gap = Math.max(...gaps);
  expect(gap).toBe(0);
  const lines = await page
    .locator(".it-title")
    .filter({ hasText: LONG_TITLE })
    .evaluate((heading) => ({
      visible: Math.round(
        heading.clientHeight / Number(getComputedStyle(heading).lineHeight.replace("px", "")),
      ),
      clipped: heading.scrollHeight > heading.clientHeight,
    }));
  expect(lines).toEqual({ visible: 2, clipped: true });
  return { rows: rows.size, gap };
}
