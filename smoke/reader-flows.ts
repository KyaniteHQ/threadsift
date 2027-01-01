import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { AUTHOR_LABEL } from "../web/src/reader/reader-text.ts";
import { ANSWER, FACT, THREAD, THREAD_LINK, THREAD_TITLE, THREAD_TOPIC } from "./reader-items.ts";
import { savedItem } from "./saved-item.ts";
import { closeReader, rows } from "./saved-page-flow.ts";

async function loadsTextCodeBeforeAnyItem(page: Page): Promise<void> {
  const itemAnswers = /\/api\/items/u;
  const textCode = "**/assets/PostText-*.js";
  const asked = Promise.withResolvers<null>();

  await page.route(textCode, async (route) => {
    asked.resolve(null);
    await route.continue();
  });
  await page.route(itemAnswers, async (route) => {
    await asked.promise;
    await route.continue();
  });

  await page.reload();
  await expect(page.locator(".reader .md").first()).toBeVisible();
  await page.unroute(itemAnswers);
  await page.unroute(textCode);
}

export async function readXThread(page: Page): Promise<void> {
  await savedItem(page.request, {
    url: THREAD_LINK,
    content: JSON.stringify(THREAD),
    digest: {
      title: THREAD_TITLE,
      topic: THREAD_TOPIC,
      tags: ["sqlite"],
      keyPoints: ["A plain copy can tear a page"],
      keptComments: ["3000000000000000011", "3000000000000000012"],
    },
  });
  await page.goto("/?view=all");

  const row = rows(page).filter({ hasText: THREAD_TITLE });

  await expect(row).toContainText("3 comments, 2 kept");
  await row.getByRole("link").first().click();

  const reader = page.locator(".reader:visible");

  await expect(reader).toContainText(FACT);
  await expect(reader).toContainText(ANSWER);

  for (const saved of [".rd-title", ".rd-points li", ".rd-orig .md"]) {
    await expect(reader.locator(saved).first()).toHaveAttribute("lang", "");
  }

  await expect(reader.getByRole("link", { name: "@bob", exact: true })).toHaveAttribute(
    "href",
    "https://x.com/bob",
  );
  await expect(reader.locator(".cm-by")).toHaveText(AUTHOR_LABEL);
  await loadsTextCodeBeforeAnyItem(page);
  await expect(reader).toContainText(FACT);
  await closeReader(page);
}
