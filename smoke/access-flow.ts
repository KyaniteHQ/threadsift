import { type Locator, type Page, expect } from "@playwright/test";
import { z } from "zod";

import { FIELDS, LOGIN, SETTINGS, SETUP } from "../web/src/access-text.ts";
import { EXPORT_TEXT } from "../web/src/export-text.ts";
import { IMPORT } from "../web/src/import-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import {
  CLEAR_SEARCH,
  EMPTY_LIST,
  INSTANCE_LABEL,
  MENU_LABEL,
  SEARCH_LABEL,
  signedInLine,
} from "../web/src/text.ts";
import { frameStaysPut } from "./frame-flow.ts";
import { holdListRead, listReads } from "./held-reads.ts";
import {
  GRID,
  LIST,
  atPhoneWidth,
  atViewport,
  layoutGroup,
  openFromMasthead,
  openOwnerMenu,
  pickLayout,
} from "./screen-checks.ts";

const PASSWORD = "a smoke password of fifteen or more";

const SETUP_CODE = z.string().min(16).parse(process.env["SETUP_CODE"]);

export const libraryHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Threadsift" });

const passwordField = (page: Page) =>
  page.getByLabel(FIELDS.password, { exact: true }).and(page.locator("input"));

export async function setUp(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel(SETUP.codeLabel, { exact: true }).fill(SETUP_CODE);
  await page.getByRole("button", { name: SETUP.continue }).click();
  await passwordField(page).fill(PASSWORD);
  await page.getByLabel(FIELDS.confirmPassword).fill(PASSWORD);
  await page.getByRole("button", { name: SETUP.create }).click();
  await expect(page.getByRole("heading", { level: 1, name: SETUP.startTitle })).toBeVisible();
  await expect(page.getByRole("button", { name: SETUP.startRestore })).toBeVisible();
  await page.getByRole("button", { name: SETUP.startEmpty }).click();
  await expect(libraryHeading(page)).toBeVisible();
}

export async function signOutAndIn(page: Page): Promise<void> {
  await openOwnerMenu(page);
  await page.getByRole("button", { name: SETTINGS.signOut, exact: true }).click();
  await expect(page).toHaveTitle("Sign in to Threadsift");
  expect((await page.request.get("/api/items")).status()).toBe(401);
  await passwordField(page).fill(PASSWORD);
  await page.getByRole("button", { name: LOGIN.signIn }).click();
  await expect(libraryHeading(page)).toBeVisible();
}

const ENTRIES = [
  SETTINGS.instanceSettings,
  SETTINGS.tokensTitle,
  EXPORT_TEXT.sectionTitle,
  IMPORT.settingsLink,
  SETTINGS.signOut,
];

const DISMISSED = "data-dismissed";

const banner = (page: Page) => page.getByRole("banner");

const layoutLabel = (page: Page, name: string) =>
  layoutGroup(page).getByRole("radio", { name, exact: true }).locator("..");

async function openSectionFromMenu(page: Page, entry: string): Promise<void> {
  await openOwnerMenu(page);
  await page.getByRole("dialog").getByRole("link", { name: entry, exact: true }).click();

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

  const menu = page.getByRole("dialog");

  await expect(menu.getByText(signedInLine(host), { exact: true })).toBeVisible();
  await expect(menu.locator(".om-row")).toHaveText(ENTRIES);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await openSectionFromMenu(page, SETTINGS.tokensTitle);
  await expect(banner(page)).toHaveCount(1);
  await openSectionFromMenu(page, EXPORT_TEXT.sectionTitle);
}

function tipOf(label: Locator): Promise<{ shown: boolean; text: string; below: boolean }> {
  return label.evaluate((element) => {
    const tip = getComputedStyle(element, "::after");
    const shown = tip.display !== "none";

    return {
      shown,
      text: tip.content,
      below: shown && Number(tip.top.replace("px", "")) >= element.getBoundingClientRect().height,
    };
  });
}

async function expectTip(label: Locator, name: string): Promise<void> {
  await expect.poll(() => tipOf(label)).toEqual({ shown: true, text: `"${name}"`, below: true });
}

async function expectNoTip(label: Locator): Promise<void> {
  await expect.poll(async () => (await tipOf(label)).shown).toBe(false);
}

async function tipsOnAPhone(page: Page): Promise<void> {
  const grid = layoutLabel(page, GRID);
  const list = layoutLabel(page, LIST);
  const search = page.getByRole("searchbox");

  await expect(layoutGroup(page).locator(".lay-w").first()).toBeHidden();
  await expectNoTip(grid);

  await grid.hover();
  await expectTip(grid, GRID);
  await page.keyboard.press("Escape");
  await expectNoTip(grid);

  await search.focus();
  await page.keyboard.press("Tab");
  await expectTip(list, LIST);
  await page.keyboard.press("Escape");
  await expectNoTip(list);

  await page.mouse.move(0, 400);
  await search.focus();
  await grid.hover();
  await expectTip(grid, GRID);
  await expect(layoutGroup(page)).not.toHaveAttribute(DISMISSED);
  await page.keyboard.press("Escape");
  await expect(layoutGroup(page)).toHaveAttribute(DISMISSED, "true");
  await expectNoTip(grid);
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

export async function emptyLibraryLayout(page: Page): Promise<void> {
  await page.goto("/");
  await expect(layoutGroup(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: EMPTY_LIST.heading })).toBeVisible();
  await expect(page.getByText(EMPTY_LIST.line)).toBeVisible();
  await pickLayout(page, GRID, "grid");
  await expect(page.getByRole("heading", { name: EMPTY_LIST.heading })).toBeVisible();
  await pickLayout(page, LIST, "list");
}

export async function noReaderWithoutMatches(page: Page): Promise<void> {
  const reader = page.locator(".reader");

  await expect(reader).toBeVisible();
  await page.getByLabel(SEARCH_LABEL, { exact: true }).fill("no item holds this text");
  await expect(page.getByRole("button", { name: CLEAR_SEARCH })).toBeVisible();
  await expect(reader).toHaveCount(0);
  await expect(page.locator(".reader-ph")).toBeVisible();
  await page.getByRole("button", { name: CLEAR_SEARCH }).click();
  await expect(reader).toBeVisible();
}

async function mastheadFits(page: Page): Promise<void> {
  const width = 800;
  const nav = banner(page).getByRole("navigation");

  await atViewport(page, { width, height: 800 }, async () => {
    await page.goto("/");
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
      page.getByRole("dialog").getByRole("navigation").getByRole("link", { name: "Index" }),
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
  await pickLayout(page, GRID, "grid");

  const open = page.locator("dialog.st-pop");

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

async function menuSurvivesAPageLoading(page: Page): Promise<void> {
  await page.goto("/");
  await page.route("**/api/log*", async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, 1500);
    });
    await route.continue();
  });
  await openFromMasthead(page, LOG_PAGE.masthead);
  await openOwnerMenu(page);
  await expect(page.locator("tr.lg-row").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.unroute("**/api/log*");
}

async function menuSurvivesTheListLoading(page: Page): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await page.route(listReads, holdListRead);
  await page.goto("/");
  await openOwnerMenu(page);
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.unroute(listReads, holdListRead);
}

export async function mastheadFlow(page: Page): Promise<void> {
  await instanceMenu(page);
  await layoutToggle(page);
  await mastheadFits(page);
  await panelClosesWhenMastheadIsCovered(page);
  await menuSurvivesAPageLoading(page);
  await menuSurvivesTheListLoading(page);
  await frameStaysPut(page);
}
