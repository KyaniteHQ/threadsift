import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { SHELF_TEXT } from "../web/src/shelf-text.ts";
import { signOutAndIn } from "./access-flow.ts";
import { FIRST, SECOND, backControl, rows } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { heldGet, heldRequest } from "./held-reads.ts";
import { READ_THROUGH, TALL, markedPage, scrolledTo } from "./marks-reader-flow.ts";
import { fontFile, reader } from "./reader-side-items.ts";
import { itemStatus, markedElsewhere, runOnDatabase, savedItem } from "./saved-item.ts";
import { atViewport } from "./screen-checks.ts";

const LATE = markedPage("late-fit", "Fits before its fonts", 10);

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

async function lateFitBesideAnotherTab(page: Page, { first, second }: AddressItems) {
  const late = await savedItem(page.request, LATE);
  const other = await page.context().newPage();
  const fonts = heldGet();

  await markedElsewhere(page.request, first, false);
  await markedElsewhere(page.request, second, false);
  await readSome(other, second, 20);
  await page.route(fontFile, fonts.hold);
  await atViewport(page, TALL, async () => {
    await page.goto(`/items/${String(late)}`);
    await expect(reader(page).locator(".rd-orig .md")).toBeVisible();
    await fonts.reached;
    await readSome(other, first, 25);
    await readSome(other, second, 30);
    fonts.release();
    await expect
      .poll(async () => (await itemStatus(page.request, late)).readToEnd, "the late fit")
      .toBe(true);
  });
  await page.unroute(fontFile);
  await other.close();
  await page.goto("/");
  await expect(lead(page)).toHaveText(SECOND.itemTitle);
}

async function withoutStorage(page: Page, first: number): Promise<void> {
  const browser = page.context().browser();
  if (browser === null) throw new Error("The storage check needs the page's browser");

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });

  try {
    await context.addCookies(await page.context().cookies());
    await context.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new Error("storage refuses");
      };
    });
    const other = await context.newPage();

    await readSome(other, first, 40);
    await backControl(other).click();
    await expect(lead(other)).toHaveText(READ_THROUGH.page.title);
  } finally {
    await context.close();
  }
}

async function signOutForgets(page: Page, second: number, key: string): Promise<void> {
  const remembered = () =>
    page.evaluate(
      () => Object.keys(localStorage).filter((name) => name.includes(".reading.")).length,
    );

  await readSome(page, second, 45);
  expect(await remembered(), "the Item last read here").toBe(1);
  await backControl(page).click();
  await signOutAndIn(page, key);
  expect(await remembered(), "after the sign-out").toBe(0);
}

export async function shelfFlow(
  page: Page,
  { items, key }: Readonly<{ items: AddressItems; key: string }>,
): Promise<void> {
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
  await test.step("an Item that fits on one screen once its fonts arrive does not replace what another tab read meanwhile", () =>
    lateFitBesideAnotherTab(page, items));
  await test.step("a browser without storage continues the newest saved Started Item", () =>
    withoutStorage(page, first));
  await test.step("a sign-out forgets the Item last read here", () =>
    signOutForgets(page, second, key));
}
