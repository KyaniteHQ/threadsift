import type { Page } from "@playwright/test";

import { libraryHeader } from "../../smoke/library-header.ts";
import { mainPages } from "../../smoke/screen-checks.ts";
import { SavedItemResponseSchema } from "../../src/core/contract/item-route-wire.ts";
import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { answerJson } from "../answer-json.ts";
import { X_ITEMS } from "../sample-instance/library-x.ts";
import type { Steps } from "./presses.ts";

function watchLibraryDraws(page: Page) {
  return page.evaluateHandle(() => {
    const draws: Array<boolean> = [];
    const watch = new MutationObserver(() => {
      if (document.querySelector(".lib")) draws.push(document.querySelector(".zero") !== null);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      return draws;
    };
  });
}

export const returnToLibrary: Steps = async (page, tools) => {
  await page.locator(".zero").waitFor();
  await mainPages(page).getByRole("link", { name: "Index", exact: true }).click();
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
  const { item } = await answerJson("POST /api/items", response, SavedItemResponseSchema);
  const measured = async () => {
    const layouts = await watchLibraryDraws(page);
    await page.goBack();
    await page.locator('.lib a[href^="/items/"]').first().waitFor();
    await tools.settle();
    const draws = await layouts.evaluate((read) => read());
    process.stdout.write(
      `${JSON.stringify({ returnVisitEmpty: draws, width: page.viewportSize()?.width })}\n`,
    );
    if (draws.length === 0 || draws.some(Boolean)) {
      throw new Error("Library drew an earlier visit's empty layout");
    }
  };
  await withCleanup({ event: "synthetic-item-not-deleted", fields: {} }, measured, async () => {
    await page.request.delete(`${items}/${String(item.id)}`, {
      headers: {
        origin,
        ...(await libraryHeader(page.request, new URL("/api/session", page.url()).href)),
      },
      failOnStatusCode: true,
    });
  });
};
