import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { MORE_LABEL } from "../web/src/reader/reader-text.ts";
import { DELETE_LABEL, UNDO_LABEL } from "../web/src/store/delete-text.ts";
import { readyItem } from "./saved-item.ts";
import { menuEntry, messages } from "./screen-checks.ts";

const PAST_THE_UNDO_WINDOW_MS = 9000;

const DELETED = {
  url: "https://example.com/guides/to-delete",
  page: { markdown: "A page the owner deletes.", title: "A page to delete" },
};

export async function deleteWithUndo(page: Page): Promise<void> {
  const id = await readyItem(page.request, DELETED);
  const path = `/api/items/${String(id)}/delete`;
  const row = page.locator(`article.it[data-key="${String(id)}"]`);
  const notice = messages(page).filter({ hasText: `Deleting “${DELETED.page.title}”` });
  const sent: Array<string> = [];

  page.on("request", (request) => {
    const { pathname } = new URL(request.url());

    if (pathname.endsWith("/delete")) sent.push(pathname);
  });

  async function askToDelete(): Promise<void> {
    await row.getByRole("link").first().click();
    await page.getByRole("button", { name: MORE_LABEL, exact: true }).click();
    await menuEntry(page, DELETE_LABEL).click();
    await expect(notice).toBeVisible();
    await expect(row).toHaveCount(0);
  }

  await page.clock.install();
  await page.goto("/?view=all");
  await askToDelete();
  await messages(page).getByRole("button", { name: UNDO_LABEL, exact: true }).click();
  await expect(row).toBeVisible();
  await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);
  expect(sent, "no delete is sent after Undo").toEqual([]);
  await askToDelete();

  const answered = page.waitForResponse((answer) => new URL(answer.url()).pathname === path);

  await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);
  expect((await answered).status()).toBe(200);
  expect(sent, "the deletes sent: none for the press that was undone").toEqual([path]);
  await page.reload();
  await expect(row).toHaveCount(0);
  await expect(page.locator("article.it").first()).toBeVisible();
  expect((await page.request.get(`/api/items/${String(id)}`)).status()).toBe(404);
}
