import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { SETTINGS } from "../web/src/access-text.ts";
import { EXPORT_TEXT } from "../web/src/export-text.ts";
import { IMPORT } from "../web/src/import-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import {
  EMPTY_LIST,
  INSTANCE_LABEL,
  MENU_LABEL,
  PAGES_NAV_LABEL,
  signedInLine,
} from "../web/src/text.ts";
import { emptyScreensStayPut, frameStaysPut } from "./frame-flow.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { atViewport, menuEntry, openFromMasthead, openOwnerMenu } from "./screen-checks.ts";

const ENTRIES = [
  SETTINGS.instanceSettings,
  SETTINGS.tokensTitle,
  EXPORT_TEXT.sectionTitle,
  IMPORT.settingsLink,
  "Bot setup",
  SETTINGS.signOut,
];

const banner = (page: Page) => page.getByRole("banner");

async function openSectionFromMenu(page: Page, entry: string): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, entry).click();

  const heading = page.getByRole("heading", { level: 2, name: entry, exact: true });

  await expect(heading).toBeInViewport();
  await expect(heading).toBeFocused();
}

async function instanceMenu(page: Page): Promise<void> {
  const host = new URL(page.url()).host;

  await page.goto("/");
  await expect(banner(page)).toHaveCount(1);

  const button = banner(page).getByRole("button", { name: INSTANCE_LABEL });

  await expect(button).toHaveText(INSTANCE_LABEL);
  await expect(banner(page)).not.toContainText(host);
  await openOwnerMenu(page);

  const menu = page.getByRole("menu");

  await expect(menu.getByText(signedInLine(host), { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText(ENTRIES);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await openSectionFromMenu(page, SETTINGS.tokensTitle);
  await expect(banner(page)).toHaveCount(1);
  await openSectionFromMenu(page, EXPORT_TEXT.sectionTitle);
}

async function expectFirstRun(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true })).toBeVisible();
  await expect(page.getByText(EMPTY_LIST.line)).toBeVisible();
  await expect(page.getByRole("link", { name: "AI settings", exact: true })).toHaveAttribute(
    "href",
    "/settings#ai",
  );
}

export async function emptyLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expectFirstRun(page);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await emptyScreensStayPut(page);
}

async function mastheadFits(page: Page): Promise<void> {
  const width = 800;
  const nav = banner(page).getByRole("navigation");

  await atViewport(page, { width, height: 800 }, async () => {
    await page.goto("/");
    await expect(banner(page)).toHaveJSProperty("inert", false);
    await expect(nav).toBeVisible();
    await expect(banner(page).getByRole("button", { name: INSTANCE_LABEL })).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "28px";
    });

    const menu = banner(page).getByRole("button", { name: MENU_LABEL, exact: true });

    await expect(menu).toBeVisible();
    await expect(nav).toBeHidden();

    const box = await menu.boundingBox();

    expect((box?.x ?? width) + (box?.width ?? width)).toBeLessThanOrEqual(width);

    await menu.click();
    await expect(
      page
        .getByRole("menu")
        .getByRole("group", { name: PAGES_NAV_LABEL, exact: true })
        .getByRole("menuitem", { name: "Index", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await expect(nav).toBeVisible();
  });
}

async function panelClosesWhenMastheadIsCovered(page: Page): Promise<void> {
  await page.goto("/");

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
  await expect(banner(page).getByRole("button", { name: INSTANCE_LABEL })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
}

const logReads = (url: URL) => url.pathname === "/api/log";

async function menuSurvivesAPageLoading(page: Page): Promise<void> {
  const log = heldGet();

  await page.goto("/");
  await page.route(logReads, log.hold);
  await openFromMasthead(page, LOG_PAGE.masthead);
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

  await page.route(listReads, list.hold);
  await page.goto("/");
  await openOwnerMenu(page);
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.locator("article.it")).toHaveCount(0);
  list.release();
  await expect(page.locator("article.it").first()).toBeVisible();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.unroute(listReads, list.hold);
}

export async function mastheadFlow(page: Page): Promise<void> {
  await instanceMenu(page);
  await mastheadFits(page);
  await panelClosesWhenMastheadIsCovered(page);
  await menuSurvivesAPageLoading(page);
  await menuSurvivesTheListLoading(page);
  await frameStaysPut(page);
}
