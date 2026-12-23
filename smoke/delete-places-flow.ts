import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { FIRST, addressOf, backControl, rowOf } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import {
  LONG_AFTER_MS,
  deleteFromTheReader,
  openThenPause,
  pauseClock,
  said,
  undo,
} from "./delete-presses.ts";
import { MENU_MOVES_MS } from "./marks-reader-flow.ts";
import { mainPages, menuEntry, openOwnerMenu } from "./screen-checks.ts";
import { lead, readSome, shelf } from "./shelf-flow.ts";

const linksTo = (page: Page, id: number) =>
  page.locator(
    `:is(main, .reader) a:is([href="/items/${String(id)}"], [href^="/items/${String(id)}?"]):visible`,
  );

const drawn = (page: Page) => page.locator("main .empty, main ol > li, main .lg-row").first();

async function follow(page: Page, name: string): Promise<void> {
  await mainPages(page).getByRole("link", { name, exact: true }).click();
}

async function followFromMenu(page: Page, name: string): Promise<void> {
  await openOwnerMenu(page);
  await page.clock.runFor(MENU_MOVES_MS);
  await menuEntry(page, name).press("Enter");
}

type Opens = Readonly<{ masthead: string; title: string }>;

async function everyPlace(
  page: Page,
  { second }: AddressItems,
  check: () => Promise<void>,
): Promise<void> {
  const look = async (open: typeof follow, { masthead, title }: Opens) => {
    await open(page, masthead);
    await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    await expect(drawn(page)).toBeVisible();
    await check();
  };

  await follow(page, INDEX_PAGE.masthead);
  await page.getByRole("link", { name: FIRST.name, exact: true }).click();
  await expect(linksTo(page, second).first()).toBeVisible();
  await check();
  await linksTo(page, second).first().click();
  await expect(page).toHaveURL(addressOf(second));
  await expect(page.locator(".reader .rd-orig .md")).toBeVisible();
  await check();
  await backControl(page).click();
  await look(follow, HIGHLIGHTS_PAGE);
  await look(followFromMenu, LOG_PAGE);
  await look(followFromMenu, PROPOSALS_PAGE);
}

export async function hiddenEverywhereUntilUndo(
  page: Page,
  items: AddressItems,
  sent: ReadonlyArray<number>,
): Promise<void> {
  const { first } = items;

  await readSome(page, first, 55);
  await pauseClock(page);
  await backControl(page).click();
  await expect(lead(page)).toHaveText(FIRST.itemTitle);
  await lead(page).getByRole("link").click();
  await expect(page).toHaveURL(addressOf(first));
  await deleteFromTheReader(page, FIRST.itemTitle);
  await expect(shelf(page).getByRole("listitem").first()).toBeVisible();
  await expect(shelf(page).getByText(FIRST.itemTitle)).toHaveCount(0);
  await everyPlace(page, items, () => expect(linksTo(page, first)).toHaveCount(0));
  await undo(page).click();
  await expect(said(page, "waiting", FIRST.itemTitle)).toHaveCount(0);
  await expect(linksTo(page, first).first()).toBeFocused();
  await everyPlace(page, items, () => expect(linksTo(page, first).first()).toBeVisible());
  await page.clock.runFor(LONG_AFTER_MS);
  await openThenPause(page, "/?view=all");
  await expect(rowOf(page, first)).toBeVisible();
  expect(sent, "the deletes sent after an Undo").toEqual([]);
}
