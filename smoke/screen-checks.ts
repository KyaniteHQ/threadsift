import type { Locator, Page } from "@playwright/test";

import type { SettingId } from "../web/src/base/address.ts";
import { SETTING_TITLES } from "../web/src/base/settings-text.ts";
import { MENU_LABEL, MESSAGES_LABEL, MORE_LABEL } from "../web/src/base/text.ts";

export function shownText(
  scope: Locator | Page,
  text: string | RegExp,
  options?: { exact?: boolean },
): Locator {
  return scope.getByText(text, options).and(scope.locator(":not(.sr-only, .sr-only *)"));
}

export const messages = (page: Page) =>
  page.getByRole("region", { name: MESSAGES_LABEL, exact: true }).locator(":scope > div");

export async function openOwnerMenu(page: Page): Promise<void> {
  await page.getByRole("banner").getByRole("button", { name: MENU_LABEL, exact: true }).click();
}

export const menuEntry = (page: Page, name: string) =>
  page.getByRole("menu").getByRole("menuitem", { name, exact: true });

export async function openReaderMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: MORE_LABEL, exact: true }).click();
}

export const settingEntry = (page: Page, id: SettingId) =>
  page.getByRole("button", { name: new RegExp(`^${SETTING_TITLES[id]} `, "u") });

export const setting = (page: Page, id: SettingId) =>
  page.getByRole("region", { name: SETTING_TITLES[id], exact: true });
