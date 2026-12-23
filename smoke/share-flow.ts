import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { CARD_TITLES, PASTE_LABEL } from "../web/src/text.ts";
import { signIn } from "./access-flow.ts";
import { LIBRARY, backControl, openFirstRow, rows } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { removedItem } from "./saved-item.ts";
import { cardTitle } from "./saved-page-flow.ts";

const addedCard = (page: Page) => cardTitle(page, CARD_TITLES.added);

export async function savedShare(page: Page, { shared }: AddressItems, key: string): Promise<void> {
  const share = `/?saved=${String(shared)}`;
  const waiting = new RegExp(`/\\?saved=${String(shared)}$`, "u");
  const reads = (url: URL) => url.pathname === `/api/items/${String(shared)}/status`;
  const failed = page.waitForEvent("requestfailed", (request) => reads(new URL(request.url())));

  await page.route(reads, (route) => route.abort("connectionrefused"));
  await page.goto(share);
  await failed;
  await openFirstRow(page);
  await backControl(page).click();
  await expect(page).toHaveURL(LIBRARY);
  await expect(rows(page).first()).toBeVisible();
  await page.unroute(reads);
  await page.goBack();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(addedCard(page)).toHaveCount(0);

  await page.goBack();
  await expect(addedCard(page)).toBeVisible();
  await expect(page).toHaveURL(LIBRARY);
  await page.reload();
  await expect(rows(page).first()).toBeVisible();
  await expect(addedCard(page)).toHaveCount(0);

  await page.context().clearCookies();
  await page.goto(share);
  await expect(page).toHaveTitle("Sign in to Threadsift");
  await expect(page).toHaveURL(waiting);
  await signIn(page, key);
  await expect(addedCard(page)).toBeVisible();
  await expect(page).toHaveURL(LIBRARY);

  expect(await removedItem(page.request, shared)).toBe(204);
  await page.goto(share);
  await expect(page).toHaveURL(LIBRARY);
  await expect(addedCard(page)).toHaveCount(0);
}

export async function sharedLink(page: Page): Promise<void> {
  const link = "https://example.com/addresses/typed";
  const share = `/?link=${encodeURIComponent(link)}`;
  const field = page.getByRole("textbox", { name: PASTE_LABEL, exact: true });

  await page.goto(share);
  await expect(field).toHaveValue(link);
  await page.reload();
  await expect(field).toHaveValue(link);
  await expect(page).toHaveURL(share);
  await openFirstRow(page);
  await page.goBack();
  await expect(page).toHaveURL(LIBRARY);
}
