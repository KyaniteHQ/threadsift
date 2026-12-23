import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import {
  FIRST,
  LIBRARY,
  NOTE_WORD,
  SECOND,
  addressOf,
  backControl,
  rows,
} from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";

const SEARCHED = new RegExp(`/highlights\\?q=${NOTE_WORD}$`, "u");

export async function backToTheStart(page: Page, { first, second }: AddressItems): Promise<void> {
  const heading = page.getByRole("heading", {
    level: 1,
    name: HIGHLIGHTS_PAGE.title,
    exact: true,
  });
  const found = page.locator(".hp-it");

  await page.goto("/highlights");
  await page
    .getByRole("searchbox", { name: HIGHLIGHTS_PAGE.searchLabel, exact: true })
    .fill(NOTE_WORD);
  await expect(page).toHaveURL(SEARCHED);
  await expect(found).toHaveCount(1);
  await found.getByRole("link", { name: FIRST.itemTitle }).click();
  await expect(page).toHaveURL(addressOf(first, String.raw`\?note`));
  await page.locator(".reader").getByRole("link", { name: SECOND.itemTitle }).click();
  await expect(page).toHaveURL(addressOf(second));
  await expect(page).toHaveTitle(`${SECOND.itemTitle}, Threadsift`);
  await expect(backControl(page)).toHaveAccessibleName(HIGHLIGHTS_PAGE.title);

  await backControl(page).click();
  await expect(page).toHaveURL(SEARCHED);
  await expect(heading).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(addressOf(second));
  await expect(page).toHaveTitle(`${SECOND.itemTitle}, Threadsift`);
  await page.goForward();
  await expect(page).toHaveURL(SEARCHED);
  await expect(found).toHaveCount(1);
  await expect(heading).toBeVisible();

  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(addressOf(first, String.raw`\?note`));
  await expect(page).toHaveTitle(`${FIRST.itemTitle}, Threadsift`);
  await page.reload();
  await backControl(page).click();
  await expect(heading).toBeVisible();
}

export async function entryOfAnOlderRelease(page: Page, { first }: AddressItems): Promise<void> {
  await page.goto(`/items/${String(first)}`);
  await page.evaluate(() => {
    history.replaceState({ from: "/highlights" }, "", location.href);
  });
  await page.reload();
  await backControl(page).click();
  await expect(page).toHaveURL(LIBRARY);
  await expect(rows(page).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(addressOf(first));
}
