import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { AUTHOR_LABEL } from "../web/src/reader/reader-text.ts";
import { ANSWER, FACT, THREAD, THREAD_LINK, THREAD_TITLE, THREAD_TOPIC } from "./reader-items.ts";
import { savedItem } from "./saved-item.ts";
import { closeReader, rows } from "./saved-page-flow.ts";

export async function readXThread(page: Page): Promise<void> {
  await savedItem(page.request, {
    url: THREAD_LINK,
    content: JSON.stringify(THREAD),
    digest: {
      title: THREAD_TITLE,
      topic: THREAD_TOPIC,
      tags: ["sqlite"],
      summary: "Use the online backup command.\nCheck the copy opens.",
      keyPoints: ["A plain copy can tear a page"],
      keptComments: ["3000000000000000011", "3000000000000000012"],
    },
  });
  await page.goto("/?view=all");

  const row = rows(page).filter({ hasText: THREAD_TITLE });

  await expect(row).toContainText("3 comments, 2 kept");
  await row.getByRole("link").first().click();

  const reader = page.locator(".reader");

  await expect(reader).toContainText(FACT);
  await expect(reader).toContainText(ANSWER);
  await expect(reader.getByRole("link", { name: "@bob", exact: true })).toHaveAttribute(
    "href",
    "https://x.com/bob",
  );
  await expect(reader.locator(".cm-by")).toHaveText(AUTHOR_LABEL);
  await closeReader(page);
}
