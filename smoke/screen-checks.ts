import type { Locator, Page } from "@playwright/test";

import { COMMENTS_TITLE } from "../src/core/contract/reader-text.ts";
import { settingPath } from "../web/src/base/address.ts";
import type { SettingId } from "../web/src/base/address.ts";
import { SETTING_TITLES, SETTINGS_PAGE } from "../web/src/base/settings-text.ts";
import { MENU_LABEL, MESSAGES_LABEL, PAGES_NAV_LABEL } from "../web/src/base/text.ts";
import { MORE_LABEL } from "../web/src/reader/reader-text.ts";

export function shownText(
  scope: Locator | Page,
  text: string | RegExp,
  options?: { exact?: boolean },
): Locator {
  return scope.getByText(text, options).and(scope.locator(":not(.vh, .vh *)"));
}

export async function fontsLoaded(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
}

const MENU_NAME = new RegExp(`^${MENU_LABEL}\\b`, "u");

export const messages = (page: Page) =>
  page.getByRole("region", { name: MESSAGES_LABEL, exact: true }).locator(":scope > div");

export async function openOwnerMenu(page: Page): Promise<void> {
  await page.getByRole("banner").getByRole("button", { name: MENU_NAME }).click();
}

export const menuEntry = (page: Page, name: string) =>
  page.getByRole("menu").getByRole("menuitem", { name, exact: true });

export const mainPages = (page: Page) =>
  page.getByRole("navigation", { name: PAGES_NAV_LABEL, exact: true });

export async function openReaderMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: MORE_LABEL, exact: true }).click();
}

export async function jumpToComments(page: Page): Promise<void> {
  await openReaderMenu(page);
  await menuEntry(page, COMMENTS_TITLE).click();
}

export const settingEntry = (page: Page, id: SettingId) =>
  page
    .getByRole("navigation", { name: SETTINGS_PAGE.title, exact: true })
    .locator(`a[href="${settingPath(id)}"]`);

export const setting = (page: Page, id: SettingId) =>
  page.getByRole("region", { name: SETTING_TITLES[id], exact: true });
