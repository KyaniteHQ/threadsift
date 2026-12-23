import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { MORE_LABEL } from "../web/src/reader-text.ts";
import { SECOND, backControl, rowOf, rows } from "./address-items.ts";
import { highlightsGetTheFocusBack } from "./highlights-return-flow.ts";
import { KEPT_LINE, LONG_THREAD, highlightInTheFold } from "./long-thread-item.ts";
import { openControlTip } from "./reader-bar-flow.ts";
import { readerTitle } from "./reader-page-flow.ts";
import { relatedItem, savedItem } from "./saved-item.ts";
import { atPhoneWidth, atViewport } from "./screen-checks.ts";

async function expectArrived(mark: Locator): Promise<void> {
  await expect(mark).toBeFocused();
  await expect(mark).toBeInViewport();
  await expect(mark).toHaveText(KEPT_LINE);
}

async function arrivesInTheFold(page: Page, item: number, highlight: number): Promise<void> {
  const mark = page.locator(`.reader mark[data-highlights~="${String(highlight)}"]`);

  await page.goto(`/items/${String(item)}?highlight=${String(highlight)}`);
  await expectArrived(mark);
  await page.locator(".reader").getByRole("link", { name: SECOND.itemTitle }).click();
  await expect(readerTitle(page)).toHaveText(SECOND.itemTitle);
  await expect(readerTitle(page)).toBeFocused();
  await page.goBack();
  await expectArrived(mark);
  await page.goForward();
  await expect(readerTitle(page)).toHaveText(SECOND.itemTitle);
  await page.goBack();
  await expectArrived(mark);
}

const placeOf = (page: Page): Promise<number> =>
  page.locator(".reader-slot").evaluate((slot) => Math.round(slot.scrollTop));

const NOTICE_PX = 60;

const SMALL_PHONE = { width: 320, height: 640 };

async function expectSamePlace(page: Page, address: string, place: number): Promise<void> {
  await page.goto(address);
  await expect(page.locator(".reader .rd-orig .md")).toBeVisible();
  await expect
    .poll(async () => Math.abs((await placeOf(page)) - place), { message: address })
    .toBeLessThan(NOTICE_PX);
}

async function keepsTheReadingPlace(page: Page, item: number): Promise<void> {
  const address = `/items/${String(item)}`;
  const slot = page.locator(".reader-slot");

  await page.goto(address);
  await expect(page.locator(".reader .rd-orig .md")).toBeVisible();
  await slot.hover();
  await page.mouse.wheel(0, -20_000);
  await expect.poll(() => placeOf(page)).toBe(0);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => placeOf(page)).toBe(900);
  await backControl(page).click();
  await expect(slot).toHaveCount(0);
  await expectSamePlace(page, address, 900);
  await expectSamePlace(page, `${address}?highlight=999999`, 900);
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    const session: unknown = await response.json();

    await route.fulfill({ response, json: Object.assign({}, session, { state: "demo" }) });
  });
  await expectSamePlace(page, `${address}?note`, 900);
  await page.unroute("**/api/session");
}

async function commentsFromTheMenu(page: Page, item: number): Promise<void> {
  const bar = page.locator(".rd-bar");

  await atViewport(page, SMALL_PHONE, async () => {
    await page.goto("/");
    await rows(page).last().scrollIntoViewIfNeeded();
    await rowOf(page, item).getByRole("link").first().click();
    await expect(page.locator(".reader .rd-comments")).toBeVisible();
    await expect(bar.locator(".rd-cm")).toBeHidden();
    expect(await bar.evaluate((row) => row.scrollWidth - row.clientWidth)).toBe(0);
    await page.getByRole("button", { name: MORE_LABEL, exact: true }).click();
    await page.getByRole("menuitem", { name: /^Comments \d/u }).click();
    await expect(page.locator(".reader .rd-comments h3")).toBeFocused();
    await expect(page.locator(".reader .rd-comments h3")).toBeInViewport();
  });
}

export async function readerArrivals(page: Page, second: number): Promise<void> {
  const item = await savedItem(page.request, LONG_THREAD);

  await relatedItem(item, second, "Both check a copy.");

  const highlight = await highlightInTheFold(page, item);

  await test.step("an address with a Highlight in a folded reply on a later page of comments opens the reply and focuses the Highlight, also after a Related Item, Back and Forward", () =>
    arrivesInTheFold(page, item, highlight));
  await test.step("the address of a deleted Highlight and a Demo visitor's Note address return to the reading place", () =>
    keepsTheReadingPlace(page, item));
  await test.step("at 320px the Reader bar of an Item opened from the list fits, and its More menu leads to the comments", () =>
    commentsFromTheMenu(page, item));
  await test.step("the Open control of the Reader bar, an icon at 390px, shows its name on hover and on keyboard focus, and Escape hides it and keeps the Item open", () =>
    atPhoneWidth(page, () => openControlTip(page, second)));
  await test.step("each of two Highlights of one Item gets the focus back on the Highlights page, and deleting the Item there says so", () =>
    highlightsGetTheFocusBack(page));
}
