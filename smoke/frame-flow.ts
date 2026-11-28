import { type Page, expect } from "@playwright/test";

import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { GRID, LIST, atViewport, openFromMasthead, pickLayout } from "./screen-checks.ts";

type FrameEdges = Readonly<{ wordmark: number; button: number; content: number }>;

const WIDE = { width: 2560, height: 800 };

const EDGES: ReadonlyArray<readonly [string, "left" | "right"]> = [
  [".masthead .wordmark", "left"],
  [".masthead .om-btn", "right"],
  [
    '.pg-title, [data-layout="list"] .lib-side > :first-child, [data-layout="grid"] .search',
    "left",
  ],
];

async function frameEdges(page: Page): Promise<FrameEdges> {
  const [wordmark, button, content] = await page.evaluate(
    (targets) =>
      targets.map(([selector, side]) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();

        return Math.round((box?.[side] ?? Number.NaN) * 10) / 10;
      }),
    EDGES,
  );

  return {
    wordmark: wordmark ?? Number.NaN,
    button: button ?? Number.NaN,
    content: content ?? Number.NaN,
  };
}

async function expectFrame(page: Page, home: FrameEdges): Promise<void> {
  await expect
    .poll(() => frameEdges(page))
    .toEqual({ wordmark: home.wordmark, button: home.button, content: home.wordmark });
}

async function expectPage(page: Page, open: () => Promise<void>, home: FrameEdges): Promise<void> {
  await open();
  await expect(page.locator(".pg-title")).toBeVisible();
  await expectFrame(page, home);
}

async function frameOnEveryRoute(page: Page, layout: string, id: string): Promise<void> {
  await page.goto("/");
  await pickLayout(page, layout, id);
  await expect(page.locator(".lib")).toBeVisible();

  const home = await frameEdges(page);

  await expectFrame(page, home);
  await expectPage(page, () => openFromMasthead(page, INDEX_PAGE.masthead), home);
  await expectPage(page, () => openFromMasthead(page, LOG_PAGE.masthead), home);
  await expectPage(
    page,
    async () => {
      await page.goto("/settings");
    },
    home,
  );
}

export async function frameStaysPut(page: Page): Promise<void> {
  await atViewport(page, WIDE, async () => {
    await frameOnEveryRoute(page, GRID, "grid");
    await frameOnEveryRoute(page, LIST, "list");
  });
}
