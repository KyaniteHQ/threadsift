import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { STORAGE_KEY } from "../design/system/settings.ts";
import type { ItemSort } from "../src/core/contract/item-contract.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { LOAD_FAILED, RETRY_LABEL } from "../web/src/text.ts";
import { FIRST, LIBRARY, addressOf, backControl, rowOf, rows } from "./address-items.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { reader } from "./reader-side-items.ts";
import { markedElsewhere } from "./saved-item.ts";
import { PHONE, atViewport } from "./screen-checks.ts";

const DESKTOP = { width: 1440, height: 900 };

const TAB_PRESSES = 40;

const MIDDLE_ROW = 30;

const COVERED = ".masthead, .bg, .skip";

const readerCode = (url: URL) => /\/assets\/Reader-[^/]+\.js$/u.test(url.pathname);

export const readerTitle = (page: Page) => page.locator(".reader-slot .rd-title:visible");

const listPlace = (page: Page): Promise<ReadonlyArray<number>> =>
  page.evaluate(() =>
    [".lib", ".list"].map((pane) => document.querySelector(pane)?.scrollTop ?? 0),
  );

async function expectPlace(page: Page, place: ReadonlyArray<number>, when: string): Promise<void> {
  const off = (await listPlace(page)).map((top, at) => Math.abs(top - (place[at] ?? 0)));

  expect(Math.max(...off), `${when}, off its place in px`).toBeLessThanOrEqual(1);
}

export async function sortedElsewhere(page: Page, sort: ItemSort): Promise<void> {
  const other = await page.context().newPage();

  await other.goto("/api/session");
  await other.evaluate(
    ([key, picked]) => {
      const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");

      localStorage.setItem(key, JSON.stringify(Object.assign({}, kept, { sort: picked })));
    },
    [STORAGE_KEY, sort] as const,
  );
  await other.close();
}

async function tabStaysInTheReader(page: Page): Promise<void> {
  await sequence(
    Array.from({ length: TAB_PRESSES }, (_unused, at) => at),
    async () => {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate((covered) => document.activeElement?.closest(covered) ?? null, COVERED),
        "a control behind the Reader that Tab reached",
      ).toBeNull();
    },
  );
}

async function closesOnto(page: Page, id: number): Promise<void> {
  await backControl(page).click();
  await expect(page).toHaveURL(LIBRARY);
  await expect(rowOf(page, id).getByRole("link").first()).toBeFocused();
  await expect(rowOf(page, id)).toBeInViewport();
}

async function secondPageItemReturns(page: Page, last: number): Promise<void> {
  await page.goto("/?view=all");
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await rows(page).last().scrollIntoViewIfNeeded();
  await rowOf(page, last).scrollIntoViewIfNeeded();

  const place = await listPlace(page);

  expect(Math.max(...place), "the list is scrolled").toBeGreaterThan(0);
  await rowOf(page, last).getByRole("link").first().click();
  await expect(readerTitle(page)).toBeFocused();
  await tabStaysInTheReader(page);
  await expectPlace(page, place, "the list behind the Reader");
  await closesOnto(page, last);
  await expectPlace(page, place, "the list after the Reader closed");
}

async function backBeforeTheReaderLoads(page: Page): Promise<void> {
  const code = heldGet();

  await page.route(readerCode, code.hold);
  await page.goto("/");

  const link = rows(page).first().getByRole("link").first();

  await link.click();
  await code.reached;
  await expect(page).not.toHaveURL(LIBRARY);
  await page.goBack();
  await expect(page).toHaveURL(LIBRARY);
  await expect(link).toBeFocused();
  code.release();
  await page.unroute(readerCode, code.hold);
}

async function sortChangesWhileCovered(page: Page): Promise<void> {
  await page.goto("/?view=all");

  const row = rows(page).nth(MIDDLE_ROW);

  await row.scrollIntoViewIfNeeded();

  const id = Number(await row.getAttribute("data-key"));

  await row.getByRole("link").first().click();
  await expect(readerTitle(page)).toBeFocused();

  const place = await listPlace(page);
  const read = page.waitForResponse((answer) => listReads(new URL(answer.url())));

  await sortedElsewhere(page, "saved-newest");
  await read;
  await expect(rows(page).nth(MIDDLE_ROW)).not.toHaveAttribute("data-key", String(id));
  await expectPlace(page, place, "the list a Sort change read again");
  await expect(readerTitle(page)).toBeFocused();
  await closesOnto(page, id);
  await sortedElsewhere(page, "saved-oldest");
}

async function openWhileTheListFails(page: Page, first: number): Promise<void> {
  await page.route(listReads, (route) => route.abort());
  await page.goto(`/items/${String(first)}`);
  await expect(readerTitle(page)).toHaveText(FIRST.itemTitle);
  await expect(reader(page)).toContainText("An address names a page");
  await backControl(page).click();
  await expect(page).toHaveURL(LIBRARY);

  const failed = page.locator(".notice-slot", { hasText: LOAD_FAILED });

  await expect(failed).toBeVisible();
  await page.unroute(listReads);
  await failed.getByRole("button", { name: RETRY_LABEL, exact: true }).click();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await page.goto(`/items/${String(first)}`);
  await expect(page).toHaveURL(addressOf(first));
}

export async function readerOverTheLibrary(
  page: Page,
  { first, last }: Readonly<{ first: number; last: number }>,
): Promise<void> {
  await markedElsewhere(page.request, first, false);
  await sequence([PHONE, DESKTOP], (size) =>
    atViewport(page, size, async () => {
      const at = `at ${String(size.width)}px`;

      await test.step(`${at}, an Item of the second page opens over the list: the list keeps its place, Tab never reaches it, and closing puts the focus on its row`, () =>
        secondPageItemReturns(page, last));
      await test.step(`${at}, Back before the Reader has loaded leaves the focus on the row`, () =>
        backBeforeTheReaderLoads(page));
      await test.step(`${at}, a Sort change from another tab neither scrolls the covered list nor takes the focus`, () =>
        sortChangesWhileCovered(page));
      await test.step(`${at}, an Item opens from its address while the list fails`, () =>
        openWhileTheListFails(page, first));
    }),
  );
}
