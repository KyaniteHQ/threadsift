import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { LOG_PAGE } from "../web/src/log-text.ts";
import { EMPTY_LIST } from "../web/src/text.ts";
import { emptyScreensStayPut, frameStaysPut } from "./frame-flow.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { placesFlow } from "./places-flow.ts";
import {
  GRID,
  LIST,
  atPhoneWidth,
  atViewport,
  layoutGroup,
  mainPages,
  menuButton,
  openFromMenu,
  openOwnerMenu,
  pickLayout,
} from "./screen-checks.ts";

const banner = (page: Page) => page.getByRole("banner");

const layoutLabel = (page: Page, name: string) =>
  layoutGroup(page).getByRole("radio", { name, exact: true }).locator("..");

const tipOf = (page: Page, name: string) =>
  page.getByText(name, { exact: true }).filter({ visible: true });

async function expectTip(label: Locator, name: string): Promise<void> {
  const tip = tipOf(label.page(), name);

  await expect(tip).toHaveCount(1);

  const [above, below] = await Promise.all([label.boundingBox(), tip.boundingBox()]);

  expect(below?.y).toBeGreaterThanOrEqual((above?.y ?? Infinity) + (above?.height ?? 0));
}

async function expectNoTip(page: Page, name: string): Promise<void> {
  await expect(tipOf(page, name)).toHaveCount(0);
}

async function tipsOnAPhone(page: Page): Promise<void> {
  const grid = layoutLabel(page, GRID);
  const list = layoutLabel(page, LIST);
  const search = page.getByRole("searchbox");

  await expect(layoutGroup(page).locator(".lay-w").first()).toBeHidden();
  await expectNoTip(page, GRID);

  await grid.hover();
  await expectTip(grid, GRID);
  await page.keyboard.press("Escape");
  await expectNoTip(page, GRID);

  await search.focus();
  await page.keyboard.press("Tab");
  await expectTip(list, LIST);
  await page.keyboard.press("Escape");
  await expectNoTip(page, LIST);

  await page.mouse.move(0, 400);
  await search.focus();
  await grid.hover();
  await expectTip(grid, GRID);
  await page.keyboard.press("Escape");
  await expectNoTip(page, GRID);
  await list.hover();
  await expectTip(list, LIST);
}

async function layoutToggle(page: Page): Promise<void> {
  await page.goto("/");

  const words = layoutGroup(page).locator(".lay-w");

  await expect(words).toHaveText([LIST, GRID]);
  await expect(words.first()).toBeVisible();
  await atPhoneWidth(page, async () => {
    await page.goto("/");
    await tipsOnAPhone(page);
  });
  await page.goto("/");
  await pickLayout(page, GRID, "grid");
  await pickLayout(page, LIST, "list");
}

async function expectFirstRun(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true })).toBeVisible();
  await expect(page.getByText(EMPTY_LIST.line)).toBeVisible();
  await expect(page.getByRole("link", { name: "AI settings", exact: true })).toHaveAttribute(
    "href",
    "/settings#ai",
  );
}

export async function emptyLibraryLayout(page: Page): Promise<void> {
  await page.goto("/");
  await expect(layoutGroup(page)).toBeVisible();
  await expectFirstRun(page);
  await pickLayout(page, GRID, "grid");
  await expectFirstRun(page);
  await pickLayout(page, LIST, "list");
  await emptyScreensStayPut(page);
}

async function mastheadFits(page: Page): Promise<void> {
  const width = 900;
  const nav = mainPages(page);

  await atViewport(page, { width, height: 800 }, async () => {
    await page.goto("/");
    await expect(banner(page)).toHaveJSProperty("inert", false);
    await expect(nav).toBeVisible();
    await expect(menuButton(page)).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "40px";
    });

    await expect(menuButton(page)).toBeVisible();
    await expect(banner(page).getByRole("navigation")).toBeHidden();
    await expect(nav).toBeVisible();

    const box = await menuButton(page).boundingBox();

    expect((box?.x ?? width) + (box?.width ?? width)).toBeLessThanOrEqual(width);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await expect(banner(page).getByRole("navigation")).toBeVisible();
  });
}

async function panelClosesWhenMastheadIsCovered(page: Page): Promise<void> {
  await page.goto("/");
  await pickLayout(page, GRID, "grid");

  const open = page.getByRole("menu");

  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await page.goBack();
  await expect(page.locator("article.it").first().getByRole("link").first()).toBeFocused();
  await openOwnerMenu(page);
  await expect(open).toHaveCount(1);
  await page.goForward();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(open).toHaveCount(0);
  await page.goBack();
  await expect(menuButton(page)).toHaveAttribute("aria-expanded", "false");
  await pickLayout(page, LIST, "list");
  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await openOwnerMenu(page);
  await expect(open).toHaveCount(1);
  await atPhoneWidth(page, async () => {
    await expect(open).toHaveCount(0);
  });
  await page.goto("/");
}

const logReads = (url: URL) => url.pathname === "/api/log";

async function menuSurvivesAPageLoading(page: Page): Promise<void> {
  const log = heldGet();

  await page.goto("/");
  await page.route(logReads, log.hold);
  await openFromMenu(page, LOG_PAGE.masthead);
  await expect(page.getByText(LOG_PAGE.loading, { exact: true })).toBeVisible();
  await openOwnerMenu(page);
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.locator("tr.lg-row")).toHaveCount(0);
  log.release();
  await expect(page.locator("tr.lg-row").first()).toBeVisible();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.unroute(logReads, log.hold);
}

async function menuSurvivesTheListLoading(page: Page): Promise<void> {
  const list = heldGet();

  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await page.route(listReads, list.hold);
  await page.goto("/");
  await openOwnerMenu(page);
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).not.toHaveURL(/\/items\/\d+$/u);
  list.release();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(page.getByRole("menu")).toBeVisible();
  await page.unroute(listReads, list.hold);
}

export async function mastheadFlow(page: Page): Promise<void> {
  await placesFlow(page);
  await layoutToggle(page);
  await mastheadFits(page);
  await panelClosesWhenMastheadIsCovered(page);
  await menuSurvivesAPageLoading(page);
  await menuSurvivesTheListLoading(page);
  await frameStaysPut(page);
}
