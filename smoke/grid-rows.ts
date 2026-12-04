import { writeFile } from "node:fs/promises";

import { expect, type Page, type Request, test } from "@playwright/test";

import type { Settings } from "../design/system/settings-table.ts";
import { STORAGE_KEY } from "../design/system/settings.ts";
import { FILE_ROUTE, isImageRouteOf } from "../src/core/contract/file-keys.ts";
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
import { checkCardPictures, checkLoadingPicture, storedPng } from "./grid-pictures.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { itemStatus, runOnDatabase, savedItem } from "./saved-item.ts";

const VIEWPORTS = [
  { width: 360, compact: 1, comfortable: 1, bands: "phone narrow medium wide full" },
  { width: 600, compact: 2, comfortable: 2, bands: "narrow medium wide full" },
  { width: 760, compact: 3, comfortable: 2, bands: "medium wide full" },
  { width: 1080, compact: 3, comfortable: 2, bands: "wide full" },
  { width: 1680, compact: 4, comfortable: 3, bands: "full" },
];

const LONG_TITLE =
  "How to record a rehearsal in a small room and keep the quietest instruments clear when the whole ensemble plays together at the end of the piece";

const RECORDING_NOTES = Array.from(
  { length: 8 },
  () =>
    "Move the microphone away from the back wall and listen to a short recording before the next take.",
).join("\n\n");

type CardSettings = Pick<Settings, "layout" | "style" | "images" | "density">;

export async function gridRows(page: Page): Promise<void> {
  const thread = await seedGridCovers(page);
  const viewport = page.viewportSize();
  try {
    await measureGrid(page, thread);
  } finally {
    try {
      await clearGridHighlights(page, thread);
    } finally {
      if (viewport !== null) await page.setViewportSize(viewport);
    }
  }
}

async function measureGrid(page: Page, thread: number) {
  const logo = await storedPng(page, 600, 160);
  const screenshot = await storedPng(page, 180, 601);
  const avatar = await savedItem(page.request, {
    url: "https://example.com/room-avatar",
    page: {
      title: "Room avatar",
      markdown: `![Avatar](${await storedPng(page, 64, 64)})\n\n${RECORDING_NOTES}`,
    },
  });
  const social = await savedItem(page.request, {
    url: "https://example.com/room-logo",
    page: { title: "Room logo", markdown: `![Social card](${logo})\n\n${RECORDING_NOTES}` },
  });
  await expect.poll(async () => (await itemStatus(page.request, social)).image).not.toBeNull();
  const repo = "https://github.com/recording-tools/room-logo";
  await runOnDatabase(
    `update items set source='github', kind='github-repo', original_url='${repo}', normalized_url='${repo}' where id=${String(social)};
     insert into github_repos (item_id, stars, topics) values (${String(social)}, 0, '[]');`,
  );
  const failed = await savedItem(page.request, {
    url: "https://rehearsal-notes.invalid/session?take=2",
  });
  const illustrated = await savedItem(page.request, {
    url: "https://example.com/recording",
    page: {
      title: LONG_TITLE,
      author: "The recording volunteers at the neighborhood rehearsal room and community theater",
      markdown: `![Rehearsal room](${screenshot})\n\n${RECORDING_NOTES}`,
    },
  });
  const short = await savedItem(page.request, {
    url: "https://example.com/rehearsal",
    page: { title: "Rehearsal", markdown: "Notes on recording the ensemble." },
  });
  await expect.poll(async () => (await itemStatus(page.request, illustrated)).image).not.toBeNull();
  await expect.poll(async () => (await itemStatus(page.request, failed)).status).toBe("failed");
  await page.setViewportSize({ width: 1680, height: 900 });
  const measurements: string[] = ["style,images,density,width,columns,rows,maxBottomGapPx"];
  const loads: (CardSettings & { pictures: string[] })[] = [];
  const record = (request: Request) => {
    const { pathname } = new URL(request.url());
    if (request.resourceType() === "image" || pathname.startsWith(FILE_ROUTE)) {
      loads.at(-1)?.pictures.push(pathname);
    }
  };
  const loadLayout = async (settings: CardSettings) => {
    const { style, images, density } = settings;
    const saved = await page.request.patch("/api/settings/look", {
      data: { style, font: style, images, density },
    });
    expect(saved.status()).toBe(204);
    const pictures: string[] = [];
    await page.evaluate(
      ([key, value]) => {
        localStorage.setItem(key, value);
      },
      [STORAGE_KEY, JSON.stringify({ ...settings, font: settings.style })] as const,
    );
    loads.push({ ...settings, pictures });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".app").first()).toHaveAttribute("data-layout", settings.layout);
    await expect(page.locator(`article.it[data-key="${String(illustrated)}"]`)).toBeVisible();
    return pictures;
  };
  page.on("request", record);
  try {
    await sequence(["off", "on"] as const, async (images) => {
      const load = () =>
        loadLayout({ layout: "list", style: "library", density: "compact", images });
      const pictures =
        images === "on" ? await checkLoadingPicture(page, social, load) : await load();
      if (images === "on") await checkCardPictures(page, { social, avatar, illustrated });

      await expectPictureRequests(page, pictures, images, illustrated);
      if (images === "off") await keepGridHighlights(page, thread);
      await checkListedDigest(page, false);
    });
    await sequence(["library", "broadsheet", "workbench"] as const, async (style) => {
      const variants = (["compact", "comfortable"] as const).flatMap((density) =>
        (["on", "off"] as const).map((images) => ({ density, images })),
      );
      await sequence(variants, async ({ density, images }) => {
        const pictures = await loadLayout({ layout: "grid", style, images, density });
        await expect(page.locator(".app").first()).toHaveAttribute("data-style", style);
        const long = page.locator(".it-title").filter({ hasText: LONG_TITLE });
        await expect(long).toBeVisible();
        await expect(
          page.locator(".it-title").getByText("Rehearsal", { exact: true }),
        ).toBeVisible();
        await expect(page.locator("article.it").filter({ has: long }).locator("img")).toHaveCount(
          images === "on" ? 1 : 0,
        );
        await expect(
          page
            .locator(`article[data-key="${String(failed)}"]`)
            .getByRole("button", { name: /Try again/u }),
        ).toBeVisible();
        if (images === "on" && style === "library") {
          await checkGridCovers(page, failed);
          await checkCardPictures(page, { social, avatar, illustrated });
        }
        await page.evaluate(() => document.fonts.ready);
        await sequence(VIEWPORTS, async (viewport) => {
          const { width, bands } = viewport;
          await page.setViewportSize({ width, height: 900 });
          await expect(page.locator(".app").first()).toHaveAttribute("data-bp", bands);
          await checkListedDigest(page, images === "off");
          const { rows, gap, columns } = await measureRowEdges(page, {
            illustrated,
            short,
            failed,
            columns: viewport[density],
            gutter: density === "compact" ? 0 : 8,
            pictures: images === "on",
          });
          measurements.push([style, images, density, width, columns, rows, gap].join(","));
        });
        await expectPictureRequests(page, pictures, images, illustrated);
      });
    });
  } finally {
    page.off("request", record);
  }
  await writeFile(
    test.info().outputPath("card-picture-requests.jsonl"),
    loads.map((load) => JSON.stringify(load)).join("\n"),
  );
  await writeFile(test.info().outputPath("grid-row-measurements.csv"), measurements.join("\n"));
  await loadLayout({ layout: "list", style: "library", density: "compact", images: "off" });
  await removeGridHighlights(page, thread);
}

async function expectPictureRequests(
  page: Page,
  pictures: readonly string[],
  images: Settings["images"],
  illustrated: number,
) {
  if (images === "on") {
    await expect
      .poll(() => pictures.filter((path) => isImageRouteOf(path, illustrated)).length)
      .toBeGreaterThan(0);
  } else {
    await page.waitForLoadState("networkidle");
    await afterTwoFrames(page);
    expect(pictures).toEqual([]);
    await expect(page.locator("article.it .it-media")).toHaveCount(0);
  }
}

async function measureRowEdges(
  page: Page,
  fixture: Readonly<{
    illustrated: number;
    short: number;
    failed: number;
    columns: number;
    gutter: number;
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
  if (fixture.columns >= 2) expect(short.top).toBe(illustrated.top);
  if (fixture.columns >= 3) expect(failed.top).toBe(illustrated.top);
  for (const card of cards) {
    if (fixture.pictures) expect(card.pictureHeight).toBeGreaterThan(0);
    else expect(card.pictureHeight).toBe(0);
  }
  expect(failed.statusHeight).toBeGreaterThan(0);
  const rows = Map.groupBy(cards, (card) => card.top);
  const firstRow = rows.values().next().value ?? [];
  expect(firstRow).toHaveLength(fixture.columns);
  let previousBottom: number | undefined;
  const gaps: number[] = [];
  for (const row of rows.values()) {
    const rowBottom = Math.max(...row.map((card) => card.cellBottom));
    if (previousBottom !== undefined) expect(row[0]?.top).toBe(previousBottom + fixture.gutter);
    previousBottom = rowBottom;
    for (const [index, card] of row.entries()) {
      const previous = row[index - 1];
      if (previous) expect(card.left - previous.right).toBe(fixture.gutter);
    }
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
  return { rows: rows.size, gap, columns: firstRow.length };
}
