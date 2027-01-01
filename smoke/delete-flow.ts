import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { DELETE_LABEL, UNDO_LABEL } from "../web/src/store/delete-text.ts";
import { readyItem } from "./saved-item.ts";
import { menuEntry, messages, openReaderMenu } from "./screen-checks.ts";

const PAST_THE_UNDO_WINDOW_MS = 9000;

const DELETED = {
  url: "https://example.com/guides/to-delete",
  page: { markdown: "A page the owner deletes.", title: "A page to delete" },
};

export async function deleteWithUndo(page: Page): Promise<void> {
  const id = await readyItem(page.request, DELETED);
  const path = `/api/items/${String(id)}/delete`;
  const row = page.locator(`article.it[data-key="${String(id)}"]:visible`);
  const notice = messages(page).filter({ hasText: `Deleting “${DELETED.page.title}”` });
  const waiting = page.locator("article.it-deleted:visible");
  const sent: Array<string> = [];

  page.on("request", (request) => {
    const { pathname } = new URL(request.url());

    if (pathname.endsWith("/delete")) sent.push(pathname);
  });

  async function askToDelete(): Promise<void> {
    await row.getByRole("link").first().click();
    await openReaderMenu(page);
    await menuEntry(page, DELETE_LABEL).click();
    await expect(notice).toBeVisible();
    await expect(row).toHaveCount(0);
    await expect(waiting).toContainText(DELETED.page.title);
  }

  async function undoneIn(place: Locator): Promise<void> {
    await askToDelete();
    await place.getByRole("button", { name: UNDO_LABEL }).click();
    await expect(row.getByRole("link").first()).toBeFocused();
    await expect(waiting).toHaveCount(0);
    await expect(notice).toHaveCount(0);
  }

  await page.clock.install();
  await page.goto("/?view=all");
  await undoneIn(waiting);
  await undoneIn(messages(page));
  await page.goto(`/?view=all&q=${encodeURIComponent(DELETED.page.title)}`);
  await expect(page.locator("article.it:visible")).toHaveCount(1);
  await askToDelete();
  await expect(page.locator(".paste-row input:focus")).toBeVisible();
  await waiting.getByRole("button", { name: UNDO_LABEL }).click();
  await expect(waiting).toHaveCount(0);
  await page.goto("/?view=all");
  await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);
  expect(sent, "no delete is sent after Undo").toEqual([]);
  await askToDelete();
  await waiting.getByRole("button", { name: UNDO_LABEL }).focus();

  const answered = page.waitForResponse((answer) => new URL(answer.url()).pathname === path);

  await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);
  expect((await answered).status()).toBe(200);
  await expect(waiting).toHaveCount(0);
  await expect(page.locator(".it-open:focus")).toBeVisible();
  expect(sent, "the deletes sent: none for the press that was undone").toEqual([path]);
  await page.reload();
  await expect(row).toHaveCount(0);
  await expect(page.locator("article.it").first()).toBeVisible();
  expect((await page.request.get(`/api/v1/items/${String(id)}`)).status()).toBe(404);
}
