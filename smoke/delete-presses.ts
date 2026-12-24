import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import { DELETE_LABEL, UNDO_LABEL } from "../web/src/delete-text.ts";
import { MORE_LABEL } from "../web/src/reader-text.ts";
import { rowOf } from "./address-items.ts";
import type { DeletedPage } from "./delete-items.ts";
import { MENU_MOVES_MS } from "./marks-reader-flow.ts";
import { noteField } from "./reader-side-items.ts";
import { readerSlot } from "./reading-progress-flow.ts";
import { menuEntry, messages } from "./screen-checks.ts";

export const UNDO_MS = 8000;

export const LONG_AFTER_MS = 60_000;

export async function pauseClock(page: Page): Promise<void> {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
}

export async function openThenPause(page: Page, path: string): Promise<void> {
  await page.clock.resume();
  await page.goto(path);
  await expect(page.locator("main a").first()).toBeVisible();
  await pauseClock(page);
}

const TICK_MS = 100;

export async function openWhilePaused(page: Page, id: number): Promise<void> {
  await rowOf(page, id).getByRole("link").first().click();
  await expect
    .poll(async () => {
      await page.clock.runFor(TICK_MS);

      return noteField(page).isVisible();
    }, "the Reader of the Item")
    .toBe(true);
}

export const guardedDelete = (url: URL): boolean =>
  /^\/api\/items\/\d+\/delete$/u.test(url.pathname);

export const deletedId = (request: Request): number =>
  Number(new URL(request.url()).pathname.split("/").at(-2));

export function sentDeletes(page: Page): ReadonlyArray<number> {
  const sent: Array<number> = [];

  page.on("request", (request) => {
    if (guardedDelete(new URL(request.url()))) sent.push(deletedId(request));
  });

  return sent;
}

const SAID = {
  waiting: (title: string) => `Deleting “${title}”`,
  sending: (title: string) => `Deleting “${title}”`,
  changed: (title: string) => `This deletion did not go through: “${title}” has changed.`,
  unknown: (title: string) => `It is not known yet whether “${title}” was deleted.`,
} as const;

export const said = (page: Page, notice: keyof typeof SAID, title: string) =>
  messages(page).filter({ hasText: SAID[notice](title) });

export async function askToDelete(
  page: Page,
  passes: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await page.getByRole("button", { name: MORE_LABEL, exact: true }).press("Enter");
  await passes();
  await menuEntry(page, DELETE_LABEL).press("Enter");
}

export async function deleteFromTheReader(page: Page, title: string): Promise<void> {
  await askToDelete(page, () => page.clock.runFor(MENU_MOVES_MS));
  await page.clock.runFor(MENU_MOVES_MS);
  await expect(readerSlot(page)).toHaveCount(0);
  await expect(said(page, "waiting", title)).toBeVisible();
}

export async function deletedFromItsRow(page: Page, { id, title }: DeletedPage): Promise<void> {
  await openWhilePaused(page, id);
  await deleteFromTheReader(page, title);
  await expect(rowOf(page, id)).toHaveCount(0);
}

export const undo = (page: Page) =>
  messages(page).getByRole("button", { name: UNDO_LABEL, exact: true });
