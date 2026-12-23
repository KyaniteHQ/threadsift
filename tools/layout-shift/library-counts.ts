import type { Page } from "@playwright/test";

import { libraryHeader } from "../../smoke/library-header.ts";
import { menuEntry } from "../../smoke/screen-checks.ts";
import {
  ItemListResponseSchema,
  SavedItemResponseSchema,
} from "../../src/core/contract/item-route-wire.ts";
import { X_ITEMS } from "../readme-images/library-x.ts";
import { button } from "./presses.ts";
import type { Steps } from "./presses.ts";

export const thirdCountDigit: Steps = async (page, { phone, settle }) => {
  let saved = 99;
  await page.route(/\/api\/items(?:\?|$)/u, async (route) => {
    const response = await route.fetch();
    const body = ItemListResponseSchema.parse(await response.json());
    const counts = {
      ...body.counts,
      sources: body.counts.sources.map((row, at) => (at === 0 ? { ...row, count: saved } : row)),
    };
    await route.fulfill({ response, json: { ...body, counts } });
  });
  await page.reload();
  if (phone) await page.locator(".fl-toggle").click();
  const segments = page.locator(".fl-src .fl-row");
  const widths = () =>
    segments.evaluateAll((buttons) =>
      buttons.map((segment) => segment.getBoundingClientRect().width),
    );
  await segments.filter({ hasText: "99" }).waitFor();
  await settle();
  const before = await widths();
  saved = 100;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await segments.filter({ hasText: "100" }).first().waitFor();
  await settle();
  process.stdout.write(
    `${JSON.stringify({ count: "99 to 100", width: page.viewportSize()?.width, before, after: await widths() })}\n`,
  );
};

function watchLibraryDraws(page: Page) {
  return page.evaluateHandle(() => {
    const draws: Array<boolean> = [];
    const watch = new MutationObserver(() => {
      const library = document.querySelector(".lib");
      if (library) draws.push(library.classList.contains("is-empty"));
    });
    watch.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => {
      watch.disconnect();
      return draws;
    };
  });
}

export const returnToLibrary: Steps = async (page, tools) => {
  await page.locator(".lib.is-empty").waitFor();
  if (tools.phone) {
    await button(page, "Menu").click();
    await menuEntry(page, "Index").click();
  } else {
    await page
      .getByRole("link", { name: "Index", exact: true })
      .filter({ visible: true })
      .first()
      .click();
  }
  await page.waitForURL("**/topics");
  await tools.settle();
  const addedItem = X_ITEMS[0];
  if (!addedItem) throw new Error("Missing synthetic Item");
  const { url, content, digest } = addedItem;
  const items = new URL("/api/items", page.url()).href;
  const origin = new URL(items).origin;
  const response = await page.request.post(items, {
    headers: { origin },
    data: { url, content, digest },
  });
  if (!response.ok()) {
    throw new Error(`Saving the synthetic Item answered ${String(response.status())}`);
  }
  const { item } = SavedItemResponseSchema.parse(await response.json());
  try {
    const layouts = await watchLibraryDraws(page);
    await page.goBack();
    await page.locator("article.it").first().waitFor();
    await tools.settle();
    const draws = await layouts.evaluate((read) => read());
    process.stdout.write(
      `${JSON.stringify({ returnVisitEmpty: draws, width: page.viewportSize()?.width })}\n`,
    );
    if (draws.length === 0 || draws.some(Boolean)) {
      throw new Error("Library drew an earlier visit's empty layout");
    }
  } finally {
    await page.request.delete(`${items}/${String(item.id)}`, {
      headers: {
        origin,
        ...(await libraryHeader(page.request, new URL("/api/session", page.url()).href)),
      },
      failOnStatusCode: true,
    });
  }
};
