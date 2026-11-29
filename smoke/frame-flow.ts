import { type Locator, type Page, expect } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { RESIZE_LIST_LABEL, RESIZE_RAIL_LABEL } from "../web/src/text.ts";
import { GRID, LIST, atViewport, openFromMasthead, pickLayout } from "./screen-checks.ts";

type Target = readonly [selector: string, side: "left" | "right"];

type Baseline = Readonly<{ wordmark: number; button: number }>;

const WIDE = { width: 2560, height: 800 };
const LAPTOP = { width: 1284, height: 800 };
const READER_MIN_PX = 480;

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

const railHandle = (page: Page) => page.getByRole("separator", { name: RESIZE_RAIL_LABEL });
const listHandle = (page: Page) => page.getByRole("separator", { name: RESIZE_LIST_LABEL });

async function expectReadStateOnOneLine(page: Page): Promise<void> {
  const rows = await page
    .locator(".fl-seg-b")
    .evaluateAll(
      (buttons) => new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size,
    );

  expect(rows).toBe(1);
}

async function pressOn(handle: Locator, key: string): Promise<void> {
  await handle.focus();
  await handle.press(key);
}

async function expectRailAt(
  page: Page,
  baseline: Baseline,
  key: string,
  bound: "aria-valuemin" | "aria-valuemax" | null,
): Promise<void> {
  const rail = railHandle(page);

  await pressOn(rail, key);

  if (bound !== null) {
    await expect(rail).toHaveAttribute("aria-valuenow", (await rail.getAttribute(bound)) ?? "");
  }

  await expectEdges(page, [LIBRARY], baseline);
  await expectReadStateOnOneLine(page);
}

async function railAtEveryWidth(page: Page, baseline: Baseline): Promise<void> {
  await expectRailAt(page, baseline, "Home", "aria-valuemin");
  await expectRailAt(page, baseline, "End", "aria-valuemax");
  await expectRailAt(page, baseline, "Enter", null);
}

async function dragSurvivesReload(page: Page): Promise<void> {
  const rail = railHandle(page);
  const before = Number(await rail.getAttribute("aria-valuenow"));
  const box = await rail.boundingBox();

  if (box === null) throw new Error("the rail handle has no box");

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(rail).toHaveAttribute("aria-valuenow", String(before + 40));
  await page.reload();
  await expect(railHandle(page)).toHaveAttribute("aria-valuenow", String(before + 40));
  await railHandle(page).dblclick();
  await expect(railHandle(page)).toHaveAttribute("aria-valuenow", String(before));
}

async function readerKeepsItsMinimum(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".reader-slot")).toBeVisible();
  await pressOn(railHandle(page), "End");
  await pressOn(listHandle(page), "End");

  const width = (await page.locator(".reader-slot").boundingBox())?.width ?? 0;

  expect(width).toBeGreaterThanOrEqual(READER_MIN_PX);
  await pressOn(railHandle(page), "Enter");
  await pressOn(listHandle(page), "Enter");
}

async function inList(page: Page, baseline: Baseline): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(page.locator(".lib")).toBeVisible();
  await expectEdges(page, [LIBRARY], baseline);
  await railAtEveryWidth(page, baseline);
  await dragSurvivesReload(page);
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
  await atViewport(page, LAPTOP, () => readerKeepsItsMinimum(page));
}
