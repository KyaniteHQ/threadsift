import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { settingPath } from "../web/src/address.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { EMPTY_LIST } from "../web/src/text.ts";
import { emptyScreensStayPut, frameStaysPut } from "./frame-flow.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { placesFlow } from "./places-flow.ts";
import { readerTitle } from "./reader-page-flow.ts";
import { atViewport, mainPages, menuButton, openFromMenu, openOwnerMenu } from "./screen-checks.ts";

const banner = (page: Page) => page.getByRole("banner");

async function expectFirstRun(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true })).toBeVisible();
  await expect(page.getByText(EMPTY_LIST.line)).toBeVisible();
  await expect(page.getByRole("link", { name: "AI settings", exact: true })).toHaveAttribute(
    "href",
    settingPath("ai"),
  );
}

export async function emptyLibrary(page: Page): Promise<void> {
  await page.goto("/?view=all");
  await expectFirstRun(page);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await emptyScreensStayPut(page);
}

async function mastheadFits(page: Page): Promise<void> {
  const width = 1000;
  const nav = mainPages(page);

  await atViewport(page, { width, height: 800 }, async () => {
    await page.goto("/?view=all");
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
  await page.goto("/?view=all");

  const open = page.getByRole("menu");

  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(readerTitle(page)).toBeFocused();
  await page.goBack();
  await expect(page.locator("article.it").first().getByRole("link").first()).toBeFocused();
  await openOwnerMenu(page);
  await expect(open).toHaveCount(1);
  await page.goForward();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(open).toHaveCount(0);
  await page.goBack();
  await expect(menuButton(page)).toHaveAttribute("aria-expanded", "false");
}

const logReads = (url: URL) => url.pathname === "/api/log";

async function menuSurvivesAPageLoading(page: Page): Promise<void> {
  const log = heldGet();

  await page.goto("/?view=all");
  await page.route(logReads, log.hold);
  await openFromMenu(page, LOG_PAGE.masthead);
  await expect(page.getByText(LOG_PAGE.loading, { exact: true })).toBeVisible();
  await openOwnerMenu(page);
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.locator(".lg-row")).toHaveCount(0);
  log.release();
  await expect(page.locator(".lg-row").first()).toBeVisible();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.unroute(logReads, log.hold);
}

async function menuSurvivesTheListLoading(page: Page): Promise<void> {
  const list = heldGet();

  await page.route(listReads, list.hold);
  await page.goto("/?view=all");
  await openOwnerMenu(page);
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.locator("article.it")).toHaveCount(0);
  list.release();
  await expect(page.locator("article.it").first()).toBeVisible();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.unroute(listReads, list.hold);
}

export async function mastheadFlow(page: Page): Promise<void> {
  await placesFlow(page);
  await mastheadFits(page);
  await panelClosesWhenMastheadIsCovered(page);
  await menuSurvivesAPageLoading(page);
  await menuSurvivesTheListLoading(page);
  await frameStaysPut(page);
}
