import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { ShelfResponseSchema } from "../src/core/contract/shelf-contract.ts";
import { EMPTY_LIST } from "../web/src/text.ts";
import { SECOND, rows } from "./address-items.ts";
import {
  UNDO_MS,
  deleteFromTheReader,
  openThenPause,
  openWhilePaused,
  said,
} from "./delete-presses.ts";
import { listReads } from "./held-reads.ts";
import { markedElsewhere } from "./saved-item.ts";
import { shelf } from "./shelf-flow.ts";

const shelfReads = (url: URL): boolean => url.pathname === "/api/shelf";

async function answersWithOnly(page: Page, id: number): Promise<void> {
  const holds = (item: Readonly<{ id: number }>) => item.id === id;

  await page.route(listReads, async (route: Route) => {
    const response = await route.fetch();
    const list = ItemListResponseSchema.parse(await response.json());
    const items = list.items.filter(holds);

    await route.fulfill({
      response,
      json: { items, next: null, counts: { ...list.counts, total: items.length } },
    });
  });
  await page.route(shelfReads, async (route: Route) => {
    const response = await route.fetch();
    const places = ShelfResponseSchema.parse(await response.json());
    const reading = places.reading?.id === id ? places.reading : null;

    await route.fulfill({ response, json: { ...places, reading, newToday: [], older: null } });
  });
}

export async function onlyItemWaits(page: Page, second: number): Promise<void> {
  const empty = page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true });

  await markedElsewhere(page.request, second, false);
  await answersWithOnly(page, second);
  await openThenPause(page, "/?view=all");
  await openWhilePaused(page, second);
  await deleteFromTheReader(page, SECOND.itemTitle);
  await expect(page.locator("main[aria-busy=false]")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(shelf(page)).toHaveCount(0);
  await expect(page.locator(".noresults")).toHaveCount(0);
  await expect(empty).toHaveCount(0);
  await page.clock.runFor(UNDO_MS);
  await expect(empty).toBeVisible();
  await expect(said(page, "sending", SECOND.itemTitle)).toHaveCount(0);
  expect((await page.request.get(`/api/items/${String(second)}`)).status()).toBe(404);
  await page.unroute(listReads);
  await page.unroute(shelfReads);
}
