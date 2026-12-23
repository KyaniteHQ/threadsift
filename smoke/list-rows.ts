import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import { STYLE } from "../design/system/settings-table.ts";
import type { Settings } from "../design/system/settings-table.ts";
import { STORAGE_KEY } from "../design/system/settings.ts";
import { FILE_ROUTE } from "../src/core/contract/file-keys.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { rowOf } from "./address-items.ts";
import {
  checkBylines,
  checkListedDigest,
  checkListedHeadings,
  checkRepositories,
  expectListContract,
  expectTwoLines,
  keepFirstComment,
  keepInstanceLook,
  seedRows,
} from "./row-digests.ts";
import { keepRowHighlights, removeRowHighlights } from "./row-highlights.ts";
import {
  checkLeadPicture,
  checkLoadingPicture,
  checkRowPictures,
  expectPictureRequests,
  storedPng,
} from "./row-pictures.ts";
import { itemStatus, runOnDatabase, savedItem } from "./saved-item.ts";

const LONG_TITLE =
  "How to record a rehearsal in a small room and keep the quietest instruments clear when the whole ensemble plays together at the end of the piece, from the first microphone placement to the final listen through the softest passage and the closing bars";

const RECORDING_NOTES = Array.from(
  { length: 8 },
  () =>
    "Move the microphone away from the back wall and listen to a short recording before the next take.",
).join("\n\n");

type RowSettings = Pick<Settings, "images" | "style">;

export async function listRows(page: Page): Promise<void> {
  const seeded = await seedRows(page);
  const viewport = page.viewportSize();
  const restoreLook = await keepInstanceLook(page);
  try {
    await checkRows(page, seeded);
  } finally {
    try {
      await restoreLook();
    } finally {
      if (viewport !== null) await page.setViewportSize(viewport);
    }
  }
}

async function expectOneColumn(page: Page): Promise<void> {
  await expect(page.getByRole("radiogroup", { name: "Layout", exact: true })).toHaveCount(0);
  await expect(page.locator(".lib-side")).toBeVisible();

  const edges = await page.locator("article.it").evaluateAll((rows) =>
    rows.map((row) => {
      const { left, right } = row.getBoundingClientRect();

      return [left, right].join(" ");
    }),
  );

  expect(edges.length).toBeGreaterThan(1);
  expect(new Set(edges).size).toBe(1);
}

async function checkRows(page: Page, seeded: Awaited<ReturnType<typeof seedRows>>) {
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
      markdown: `![Avatar](${await storedPng(page, 64, 64)})\n\nThe rehearsal room at night\n\n${RECORDING_NOTES}`,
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
  await expect.poll(async () => (await itemStatus(page.request, illustrated)).image).not.toBeNull();
  await expect.poll(async () => (await itemStatus(page.request, failed)).status).toBe("failed");
  await page.setViewportSize({ width: 1680, height: 900 });
  const pictures: Array<string> = [];
  const record = (request: Request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/assets/")) return;
    if (request.resourceType() === "image" || pathname.startsWith(FILE_ROUTE)) {
      pictures.push(pathname);
    }
  };
  const loadRows = async (settings: RowSettings) => {
    const saved = await page.request.patch("/api/settings/look", { data: settings });
    expect(saved.status()).toBe(204);
    await page.evaluate(
      ([key, value]) => {
        localStorage.setItem(key, value);
      },
      [STORAGE_KEY, JSON.stringify({ ...settings, layout: "grid" })] as const,
    );
    pictures.length = 0;
    await page.goto("/?view=all", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".app")).toHaveAttribute("data-style", settings.style);
    await expect(rowOf(page, illustrated)).toBeVisible();
    return pictures;
  };
  page.on("request", record);
  try {
    await sequence(["off", "on"] as const, async (images) => {
      const load = () => loadRows({ style: "marker", images });
      const requested =
        images === "on" ? await checkLoadingPicture(page, social, load) : await load();
      await expectOneColumn(page);
      if (images === "on") await checkRowPictures(page, { social, avatar, illustrated });
      await expectPictureRequests(page, requested, images, illustrated);
      if (images === "off") {
        await keepRowHighlights(page, thread);
        await keepFirstComment(page);
      }
      await checkListedHeadings(page, seeded);
      await checkListedDigest(page, seeded);
    });
    await expectListContract(page, seeded);
    await checkRepositories(page);
    await page.setViewportSize({ width: 360, height: 900 });
    await sequence(STYLE.options, async ({ id: style }) => {
      await loadRows({ style, images: "off" });
      await checkBylines(page, { illustrated, unknown: avatar, rtl, thread });
      await checkListedDigest(page, seeded);
      await expectTwoLines(page.locator(".it-title").filter({ hasText: LONG_TITLE }));
      await expect(rowOf(page, failed).getByRole("button", { name: /Try again/u })).toBeVisible();
    });
  } finally {
    page.off("request", record);
  }
  await removeRowHighlights(page, thread);
  await checkLeadPicture(page, { plain: illustrated, captioned: avatar });
}
