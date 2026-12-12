import { writeFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import type { Settings } from "../design/system/settings-table.ts";
import { STORAGE_KEY } from "../design/system/settings.ts";
import { FILE_ROUTE } from "../src/core/contract/file-keys.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import {
  checkGridCovers,
  checkListedDigest,
  checkListedHeadings,
  expectCoverContract,
  keepInstanceLook,
  checkReadingTime,
  seedGridCovers,
  keepFirstComment,
} from "./grid-covers.ts";
import { keepGridHighlights, removeGridHighlights } from "./grid-highlights.ts";
import {
  checkCardPictures,
  checkLoadingPicture,
  expectPictureRequests,
  storedPng,
} from "./grid-pictures.ts";
import { measureRowEdges, VIEWPORTS } from "./grid-row-edges.ts";
import { itemStatus, runOnDatabase, savedItem } from "./saved-item.ts";

const LONG_TITLE =
  "How to record a rehearsal in a small room and keep the quietest instruments clear when the whole ensemble plays together at the end of the piece, from the first microphone placement to the final listen through the softest passage and the closing bars";

const RECORDING_NOTES = Array.from(
  { length: 8 },
  () =>
    "Move the microphone away from the back wall and listen to a short recording before the next take.",
).join("\n\n");

type CardSettings = Pick<Settings, "layout" | "style" | "images" | "density">;

export async function gridRows(page: Page): Promise<void> {
  const seeded = await seedGridCovers(page);
  const viewport = page.viewportSize();
  const restoreLook = await keepInstanceLook(page);
  try {
    await measureGrid(page, seeded);
  } finally {
    try {
      await restoreLook();
    } finally {
      if (viewport !== null) await page.setViewportSize(viewport);
    }
  }
}

async function measureGrid(page: Page, seeded: Awaited<ReturnType<typeof seedGridCovers>>) {
  const { thread } = seeded;
  const logo = await storedPng(page, 600, 160);
  const screenshot = await storedPng(page, 180, 601);
  const rtl = await savedItem(page.request, {
    url: "https://example.com/river-recording",
    page: { title: "دفتر تسجيل النهر", author: "ليلى حسن", markdown: RECORDING_NOTES },
  });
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
    `update items set source='github', kind='github-repo', article_words=null, original_url='${repo}', normalized_url='${repo}' where id=${String(social)};
     update items set article_words=null where id=${String(avatar)};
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
  const measurements: Array<string> = ["style,images,density,width,columns,rows,maxBottomGapPx"];
  const loads: Array<CardSettings & { pictures: Array<string> }> = [];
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
    const pictures: Array<string> = [];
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
  const reading = { illustrated, unknown: avatar, rtl, thread };
  page.on("request", record);
  try {
    await sequence(["off", "on"] as const, async (images) => {
      const load = () =>
        loadLayout({ layout: "list", style: "library", density: "compact", images });
      const pictures =
        images === "on" ? await checkLoadingPicture(page, social, load) : await load();
      if (images === "on") await checkCardPictures(page, { social, avatar, illustrated });

      await expectPictureRequests(page, pictures, images, illustrated);
      if (images === "off") {
        await keepGridHighlights(page, thread);
        await keepFirstComment(page);
      }
      await checkListedHeadings(page, seeded);
      await checkListedDigest(page, false, seeded);
    });
    const covers = await expectCoverContract(page, seeded);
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
          await checkGridCovers(page, failed, covers);
          await checkCardPictures(page, { social, avatar, illustrated });
        }
        await page.evaluate(() => document.fonts.ready);
        await sequence(VIEWPORTS, async (viewport) => {
          const { width } = viewport;
          await page.setViewportSize({ width, height: 900 });
          await expect(page.locator(".app").first()).toHaveAttribute("data-bp", viewport.bands);
          await expect
            .poll(() =>
              page
                .locator(".items")
                .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length),
            )
            .toBe(viewport[density]);
          if (width === 360 && style === "library" && images === "off") {
            await checkReadingTime(page, reading);
          }
          await checkListedHeadings(page, seeded);
          await checkListedDigest(page, images === "off", seeded);
          const { rows, gap, columns } = await measureRowEdges(page, {
            illustrated,
            short,
            failed,
            columns: viewport[density],
            gutter: density === "compact" ? 0 : 8,
            pictures: images === "on",
            title: LONG_TITLE,
          });
          measurements.push([style, images, density, width, columns, rows, gap].join(","));
        });
        await expectPictureRequests(page, pictures, images, illustrated);
      });
    });
    await page.setViewportSize({ width: 360, height: 900 });
    await sequence(["compact", "comfortable"] as const, async (density) => {
      await loadLayout({ layout: "list", style: "library", density, images: "off" });
      await checkReadingTime(page, reading);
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
