import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { SHELF_TEXT } from "../web/src/shelf-text.ts";
import { FIRST, SECOND, backControl, rows } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { heldRequest } from "./held-reads.ts";
import { READ_THROUGH, scrolledTo } from "./marks-reader-flow.ts";
import { reader } from "./reader-side-items.ts";
import { markedElsewhere, runOnDatabase } from "./saved-item.ts";

const SWAP = "**/api/shelf/older";

export const shelf = (page: Page) =>
  page.getByRole("region", { name: SHELF_TEXT.name, exact: true });

export const lead = (page: Page) => shelf(page).getByRole("article").getByRole("heading");

const older = (page: Page) =>
  shelf(page).getByRole("region", { name: SHELF_TEXT.older, exact: true });

const another = (page: Page) =>
  older(page).getByRole("button", { name: SHELF_TEXT.another, exact: true });

export async function readSome(page: Page, id: number, percent: number): Promise<void> {
  const stored = page.waitForResponse(
    (answer) => answer.url().endsWith("/reading-progress") && answer.ok(),
  );

  await page.goto(`/items/${String(id)}`);
  await expect(reader(page).locator(".rd-orig .md")).toBeVisible();
  await scrolledTo(page, percent);
  await stored;
}

async function pickIsTheItemToContinue(page: Page, { first, second }: AddressItems) {
  const today = startOfUtcDay(Date.now());

  await runOnDatabase(
    `update items set saved_at = saved_at - ${String(2 * DAY_MS)}, resurfaced_on = case id when ${String(first)} then ${String(today)} end where id in (${String(first)}, ${String(second)})`,
  );
  await runOnDatabase("update database_identity set no_older_on = null");
  await markedElsewhere(page.request, first, false);
  await markedElsewhere(page.request, second, false);
  await readSome(page, first, 35);
  await backControl(page).click();
  await expect(lead(page)).toHaveText(FIRST.itemTitle);
  await expect(another(page)).toBeVisible();
  await expect(older(page).getByRole("link")).toHaveCount(0);
}

async function anotherFromTheKeyboard(page: Page): Promise<void> {
  const swap = heldRequest("POST");

  await page.route(SWAP, swap.hold);
  await another(page).press("Enter");
  await swap.reached;
  await expect(older(page).getByRole("button")).toHaveAttribute("aria-disabled", "true");
  await expect(older(page).getByRole("button")).toBeFocused();
  swap.release();
  await expect(older(page).getByRole("link")).toHaveText(SECOND.itemTitle);
  await expect(another(page)).toBeFocused();
  await page.unroute(SWAP);
}

async function anotherWithoutAnAnswer(page: Page): Promise<void> {
  await page.route(
    SWAP,
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await another(page).click();
  await expect(older(page).getByRole("link")).toHaveCount(0);
  await expect(another(page)).toBeEnabled();
}

async function noOtherOlderItem(page: Page, second: number): Promise<void> {
  await markedElsewhere(page.request, second, true);
  await another(page).press("Enter");
  await expect(older(page).getByText(SHELF_TEXT.noOther, { exact: true })).toBeFocused();
  await expect(another(page)).toHaveCount(0);
}

async function shelfHoldsAllThereIsToRead(page: Page, first: number): Promise<void> {
  await runOnDatabase(`update items set read_to_end = 1 where id <> ${String(first)}`);
  await page.goto("/");
  await expect(shelf(page).getByRole("listitem")).toHaveCount(3);
  await expect(another(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".noresults")).toHaveCount(0);
}

async function readItemGivesItsPlace(page: Page, first: number): Promise<void> {
  await runOnDatabase(
    `update items set read_to_end = 0 where original_url = '${READ_THROUGH.url}'`,
  );
  await markedElsewhere(page.request, first, true);
  await page.reload();
  await expect(lead(page)).toHaveText(READ_THROUGH.page.title);
}

export async function shelfFlow(page: Page, items: AddressItems): Promise<void> {
  const { first, second } = items;

  await test.step("the older Item of the day that is also the Item to continue shows once, and Another stays", () =>
    pickIsTheItemToContinue(page, items));
  await test.step("Another from the keyboard keeps the focus and shows the next older Item", () =>
    anotherFromTheKeyboard(page));
  await test.step("Another without an answer shows the Item that the Instance holds", () =>
    anotherWithoutAnAnswer(page));
  await test.step("Another says when there is no other older Item, and takes the focus along", () =>
    noOtherOlderItem(page, second));
  await test.step("To read holds the shelf alone when every Item to read stands on it", () =>
    shelfHoldsAllThereIsToRead(page, first));
  await test.step("the Item last read here gives its place to another Started one once it is Read", () =>
    readItemGivesItsPlace(page, first));
}
