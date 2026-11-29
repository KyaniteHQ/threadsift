import { type Page, expect } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { GRID, LIST, atViewport, openFromMasthead, pickLayout } from "./screen-checks.ts";

type Target = readonly [selector: string, side: "left" | "right"];

type Baseline = Readonly<{ wordmark: number; button: number }>;

const WIDE = { width: 2560, height: 800 };

const WORDMARK: Target = [".masthead .wordmark", "left"];
const BUTTON: Target = [".masthead .om-btn", "right"];
const LIBRARY: Target = [
  '[data-layout="list"] .lib-side > :first-child, [data-layout="grid"] .search',
  "left",
];
const PAGE_TITLE: Target = [".pg-title", "left"];
const PAGE_BODY: Target = [".pg-col > :first-child", "left"];

const edgesOf = (page: Page, targets: readonly Target[]): Promise<number[]> =>
  page.evaluate(
    (list) =>
      list.map(([selector, side]) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();

        if (box === undefined) throw new Error(`no element matches ${selector}`);

        return Math.round(box[side] * 10) / 10;
      }),
    targets,
  );

async function expectEdges(
  page: Page,
  targets: readonly Target[],
  { wordmark, button }: Baseline,
): Promise<void> {
  await expect
    .poll(() => edgesOf(page, [WORDMARK, BUTTON, ...targets]))
    .toEqual([wordmark, button, ...targets.map(() => wordmark)]);
}

async function expectPage(
  page: Page,
  open: () => Promise<void>,
  baseline: Baseline,
): Promise<void> {
  await open();
  await expect(page.locator(".pg-title")).toBeVisible();
  await expectEdges(page, [PAGE_TITLE, PAGE_BODY], baseline);
}

const visit = (page: Page, path: string) => async (): Promise<void> => {
  await page.goto(path);
};

const fromMasthead = (page: Page, name: string) => (): Promise<void> =>
  openFromMasthead(page, name);

async function inList(page: Page, baseline: Baseline): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(page.locator(".lib")).toBeVisible();
  await expectEdges(page, [LIBRARY], baseline);
  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expectEdges(page, [LIBRARY], baseline);
  await page.goto("/");
}

export async function frameStaysPut(page: Page): Promise<void> {
  await atViewport(page, WIDE, async () => {
    await page.goto("/");
    await pickLayout(page, GRID, "grid");
    await expect(page.locator(".lib")).toBeVisible();

    const [wordmark = Number.NaN, button = Number.NaN] = await edgesOf(page, [WORDMARK, BUTTON]);
    const baseline = { wordmark, button };

    await expectEdges(page, [LIBRARY], baseline);
    await expectPage(page, fromMasthead(page, INDEX_PAGE.masthead), baseline);
    await expectPage(
      page,
      async () => {
        await page.locator('a[href^="/topics/"]').first().click();
      },
      baseline,
    );
    await expectPage(page, fromMasthead(page, HIGHLIGHTS_PAGE.masthead), baseline);
    await expectPage(page, fromMasthead(page, PROPOSALS_PAGE.masthead), baseline);
    await expectPage(page, fromMasthead(page, LOG_PAGE.masthead), baseline);
    await expectPage(page, visit(page, "/import"), baseline);
    await expectPage(page, visit(page, "/settings"), baseline);
    await expectPage(page, visit(page, "/settings/obsidian"), baseline);
    await inList(page, baseline);
  });
}
