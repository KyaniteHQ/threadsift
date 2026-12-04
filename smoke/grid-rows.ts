import { writeFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { STORAGE_KEY } from "../design/system/settings.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import {
  checkGridCovers,
  checkListedDigest,
  expectTwoLines,
  seedGridCovers,
} from "./grid-covers.ts";
import {
  clearGridHighlights,
  keepGridHighlights,
  removeGridHighlights,
} from "./grid-highlights.ts";
import { itemStatus, savedItem } from "./saved-item.ts";

const VIEWPORTS = [
  { width: 360, bands: "phone narrow medium wide full" },
  { width: 760, bands: "medium wide full" },
  { width: 1080, bands: "wide full" },
  { width: 1680, bands: "full" },
];

const LONG_TITLE =
  "How to record a rehearsal in a small room and keep the quietest instruments clear when the whole ensemble plays together at the end of the piece";

export async function gridRows(page: Page): Promise<void> {
  const thread = await seedGridCovers(page);
  const viewport = page.viewportSize();
  try {
    await measureGrid(page, thread);
    await loadLayout(page, { layout: "list", style: "library", images: "off" });
    await removeGridHighlights(page, thread);
  } finally {
    try {
      await clearGridHighlights(page, thread);
    } finally {
      if (viewport !== null) await page.setViewportSize(viewport);
    }
  }
}

async function measureGrid(page: Page, thread: number) {
  const failed = await savedItem(page.request, {
    url: "https://rehearsal-notes.invalid/session?take=2",
  });
  const picture = await page.evaluate(() => document.createElement("canvas").toDataURL());
  const illustrated = await savedItem(page.request, {
    url: "https://example.com/recording",
    page: {
      title: LONG_TITLE,
      author: "The recording volunteers at the neighborhood rehearsal room and community theater",
      markdown: `![Rehearsal room](${picture})\n\n${Array.from({ length: 8 }, () => "Move the microphone away from the back wall and listen to a short recording before the next take.").join("\n\n")}`,
    },
  });
  const short = await savedItem(page.request, {
    url: "https://example.com/rehearsal",
    page: { title: "Rehearsal", markdown: "Notes on recording the ensemble." },
  });
  await expect.poll(async () => (await itemStatus(page.request, illustrated)).image).not.toBeNull();
  await expect.poll(async () => (await itemStatus(page.request, failed)).status).toBe("failed");
  await page.setViewportSize({ width: 1680, height: 900 });
  const measurements: string[] = ["style,images,width,rows,maxBottomGapPx"];
  await loadLayout(page, { layout: "list", style: "library", images: "off" });
  await keepGridHighlights(page, thread);
  await checkListedDigest(page, false);
  await sequence(["library", "broadsheet", "workbench"], async (style) => {
    await sequence(["on", "off"], async (images) => {
      await loadLayout(page, { layout: "grid", style, images });
      await expect(page.locator(".app").first()).toHaveAttribute("data-style", style);
      const long = page.locator(".it-title").filter({ hasText: LONG_TITLE });
      await expect(long).toBeVisible();
      await expect(page.locator(".it-title").getByText("Rehearsal", { exact: true })).toBeVisible();
      await expect(page.locator("article.it").filter({ has: long }).locator("img")).toHaveCount(
        images === "on" ? 1 : 0,
      );
      await expect(
        page
          .locator(`article[data-key="${String(failed)}"]`)
          .getByRole("button", { name: /Try again/u }),
      ).toBeVisible();
      if (images === "off") await expect(page.locator("article.it .it-media")).toHaveCount(0);
      if (images === "on" && style === "library") await checkGridCovers(page, failed);
      await page.evaluate(() => document.fonts.ready);
      await sequence(VIEWPORTS, async ({ width, bands }) => {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator(".app").first()).toHaveAttribute("data-bp", bands);
        await checkListedDigest(page, images === "off");
        const { rows, gap } = await measureRowEdges(page, {
          illustrated,
          short,
          failed,
          width,
          pictures: images === "on",
        });
        measurements.push([style, images, width, rows, gap].join(","));
      });
    });
  });
  await writeFile(test.info().outputPath("grid-row-measurements.csv"), measurements.join("\n"));
}

async function loadLayout(
  page: Page,
  settings: Readonly<{ layout: string; style: string; images: string }>,
) {
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [STORAGE_KEY, JSON.stringify({ ...settings, font: settings.style })] as const,
  );
  await page.goto("/");
}

async function measureRowEdges(
  page: Page,
  fixture: Readonly<{
    illustrated: number;
    short: number;
    failed: number;
    width: number;
    pictures: boolean;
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
        top: cell.getBoundingClientRect().top,
        cellBottom: cell.getBoundingClientRect().bottom,
        bottom: bounds.bottom,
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
  if (fixture.width > 360) expect(short.top).toBe(illustrated.top);
  if (fixture.width >= 1080) expect(failed.top).toBe(illustrated.top);
  for (const card of cards) {
    if (fixture.pictures) expect(card.pictureHeight).toBeGreaterThan(0);
    else expect(card.pictureHeight).toBe(0);
  }
  expect(failed.statusHeight).toBeGreaterThan(0);
  const rows = Map.groupBy(cards, (card) => card.top);
  const gaps: number[] = [];
  for (const row of rows.values()) {
    const rowBottom = Math.max(...row.map((card) => card.cellBottom));
    const pictureBottom = Math.max(...row.map((card) => card.pictureBottom));
    const statusHeight = Math.max(...row.map((card) => card.statusHeight));
    gaps.push(...row.map((card) => Math.abs(rowBottom - card.bottom)));
    for (const card of row) {
      expect(card.title).toBeGreaterThanOrEqual(pictureBottom);
      if (!fixture.pictures) expect(card.title - card.strip).toBe(card.margin);
      expect(card.footer).toBe(card.innerBottom - statusHeight);
      expect(card.textBottom).toBe(card.footer);
      if (card.statusTop !== undefined) expect(card.statusTop).toBe(card.footer);
    }
    expect(new Set(row.map((card) => card.title)).size).toBe(1);
    expect(new Set(row.map((card) => card.footer)).size).toBe(1);
  }
  const gap = Math.max(...gaps);
  expect(gap).toBe(0);
  const heading = page.locator(".it-title").filter({ hasText: LONG_TITLE });
  await expectTwoLines(heading);
  return { rows: rows.size, gap };
}
