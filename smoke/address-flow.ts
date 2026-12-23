import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";

import { STORAGE_KEY } from "../design/system/settings.ts";
import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import {
  FIRST,
  LIBRARY,
  NOTE_WORD,
  SECOND,
  addressItems,
  addressOf,
  backControl,
  rows,
} from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { filtersInTheAddress } from "./filter-address-flow.ts";
import { lateWork } from "./late-work-flow.ts";
import { storedOwnerKey } from "./owner-session.ts";
import { atPhoneWidth } from "./screen-checks.ts";
import { savedShare, sharedLink } from "./share-flow.ts";

const SEARCHED = new RegExp(`/highlights\\?q=${NOTE_WORD}$`, "u");

async function backToTheStart(page: Page, { first, second }: AddressItems): Promise<void> {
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

async function entryOfAnOlderRelease(page: Page, { first }: AddressItems): Promise<void> {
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

export async function addressFlow(page: Page): Promise<void> {
  const key = z.string().parse(await storedOwnerKey());
  const items = await addressItems(page);

  await page.evaluate(
    ([name, value]) => {
      localStorage.setItem(name, value);
    },
    [STORAGE_KEY, JSON.stringify({ layout: "list", sort: "saved-oldest" })] as const,
  );
  await atPhoneWidth(page, async () => {
    await test.step("open an Item from a search on Highlights, go on to its Related Item and press the back control: it leads to Highlights, Back and Forward reach the Items again, and a reload keeps the way back", () =>
      backToTheStart(page, items));
    await filtersInTheAddress(page);
    await test.step("the back control on a history entry of an older release leads to the Library and adds an entry", () =>
      entryOfAnOlderRelease(page, items));
    await test.step("a shared Item outside the listed page waits on its own history entry while its read fails, shows its card when the owner goes back to it, is gone after a reload, waits through a sign-in, and leaves no trace once the Item is deleted", () =>
      savedShare(page, items, key));
    await test.step("a shared link stays in the field through a reload and leaves its entry when the owner opens an Item", () =>
      sharedLink(page));
  });
  await lateWork(page, items, key);
}
