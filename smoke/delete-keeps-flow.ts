import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PASTE_LABEL } from "../web/src/text.ts";
import { signOutAndIn } from "./access-flow.ts";
import { addressOf, rowOf } from "./address-items.ts";
import { DELETED_ALONE } from "./delete-items.ts";
import type { DeletedPage } from "./delete-items.ts";
import {
  LONG_AFTER_MS,
  deletedFromItsRow,
  openThenPause,
  pauseClock,
  undo,
} from "./delete-presses.ts";
import { listReads } from "./held-reads.ts";
import { itemStatus, removedItem } from "./saved-item.ts";
import { messages } from "./screen-checks.ts";

async function kept(page: Page, { id }: DeletedPage, sent: ReadonlyArray<number>): Promise<void> {
  await expect(messages(page)).toHaveCount(0);
  await page.clock.runFor(LONG_AFTER_MS);
  expect(sent, "the deletes sent").toEqual([]);
  expect((await itemStatus(page.request, id)).id).toBe(id);
}

export async function escapeIsUndo(
  page: Page,
  item: DeletedPage,
  sent: ReadonlyArray<number>,
): Promise<void> {
  await openThenPause(page, DELETED_ALONE);
  await deletedFromItsRow(page, item);
  await expect(undo(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rowOf(page, item.id).getByRole("link").first()).toBeFocused();
  await kept(page, item, sent);
}

export async function pasteKeeps(
  page: Page,
  item: DeletedPage,
  sent: ReadonlyArray<number>,
): Promise<void> {
  await deletedFromItsRow(page, item);

  const field = page.getByRole("textbox", { name: PASTE_LABEL, exact: true });

  await field.fill(item.url);
  await field.press("Enter");
  await expect(page).toHaveURL(addressOf(item.id));
  await kept(page, item, sent);
}

export async function leavingKeeps(
  page: Page,
  item: DeletedPage,
  sent: ReadonlyArray<number>,
): Promise<void> {
  await openThenPause(page, DELETED_ALONE);
  await deletedFromItsRow(page, item);
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  });
  await expect(rowOf(page, item.id)).toBeVisible();
  await kept(page, item, sent);
  await deletedFromItsRow(page, item);
  await openThenPause(page, DELETED_ALONE);
  await expect(rowOf(page, item.id)).toBeVisible();
  await kept(page, item, sent);
}

export async function signOutKeeps(
  page: Page,
  { item, key }: Readonly<{ item: DeletedPage; key: string }>,
  sent: ReadonlyArray<number>,
): Promise<void> {
  await deletedFromItsRow(page, item);
  await page.clock.resume();
  await signOutAndIn(page, key);
  await pauseClock(page);
  await kept(page, item, sent);
  await openThenPause(page, DELETED_ALONE);
  await expect(rowOf(page, item.id)).toBeVisible();
}

export async function undoOfAnItemGone(page: Page, item: DeletedPage): Promise<void> {
  await deletedFromItsRow(page, item);
  expect(await removedItem(page.request, item.id)).toBe(204);

  const read = page.waitForResponse((answer) => listReads(new URL(answer.url())));

  await undo(page).click();
  await read;
  await expect(messages(page)).toHaveCount(0);
  await expect(rowOf(page, item.id)).toHaveCount(0);
}
