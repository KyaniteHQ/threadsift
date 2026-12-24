import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_CHANGED, NOTE_FAILED, NOTE_KEEP_MINE, NOTE_SAVE } from "../web/src/reader-text.ts";
import { backControl, rowOf } from "./address-items.ts";
import { noteField } from "./reader-side-items.ts";
import { itemDetail, storeNote } from "./saved-item.ts";

const A = "The first text of the Note.";

const B = "The second text of the Note.";

export const saveButton = (page: Page) =>
  page.getByRole("button", { name: NOTE_SAVE, exact: true });

export const noteOf = (id: number) => (url: URL) =>
  url.pathname === `/api/items/${String(id)}/note`;

export const storedNote = async (page: Page, id: number): Promise<string | null> =>
  (await itemDetail(page.request, id)).note.body;

export async function openedFromItsRow(page: Page, id: number): Promise<void> {
  await rowOf(page, id).getByRole("link").first().click();
  await expect(noteField(page)).toBeVisible();
}

export async function reopened(page: Page, id: number): Promise<void> {
  await backControl(page).click();
  await openedFromItsRow(page, id);
}

async function startWith(page: Page, id: number, body: string): Promise<void> {
  await storeNote(page.request, id, body);
  await page.goto("/?view=all");
  await openedFromItsRow(page, id);
  await expect(noteField(page)).toHaveValue(body);
}

const expectAsked = async (page: Page, newer: string): Promise<void> => {
  await expect(page.getByText(NOTE_CHANGED, { exact: true })).toBeVisible();
  await expect(page.locator(".nt-newer blockquote")).toHaveText(newer);
};

const keepMine = (page: Page) =>
  page.getByRole("button", { name: NOTE_KEEP_MINE, exact: true }).click();

export const failed = (page: Page) => page.getByText(NOTE_FAILED, { exact: true });

async function heldSave(page: Page, id: number): Promise<void> {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  const note = noteField(page);
  const writes = noteOf(id);

  await startWith(page, id, A);
  await page.route(writes, async (route) => {
    await held;
    await route.fallback();
  });
  await note.fill(B);
  await saveButton(page).click();
  await reopened(page, id);
  await expect(note).toHaveValue(B);
  await expect(note).toHaveJSProperty("readOnly", true);
  release();
  await expect(note).toHaveJSProperty("readOnly", false);
  expect(await storedNote(page, id)).toBe(B);
  await page.unroute(writes);
  await note.fill(A);
  await saveButton(page).click();
  await expect.poll(() => storedNote(page, id)).toBe(A);
}

async function lostAnswer(page: Page, id: number): Promise<void> {
  const note = noteField(page);
  const writes = noteOf(id);

  await startWith(page, id, A);
  await page.route(writes, async (route) => {
    await route.fetch();
    await route.abort();
  });
  await note.fill(B);
  await saveButton(page).click();
  await expect(failed(page)).toBeVisible();
  await page.unroute(writes);
  await note.fill(A);
  await reopened(page, id);
  await expect(note).toHaveValue(A);
  await expectAsked(page, B);
  await keepMine(page);
  await expect.poll(() => storedNote(page, id)).toBe(A);
}

export async function noteSaves(page: Page, id: number): Promise<void> {
  await test.step("a Note save that runs while the Reader closes and opens again shows its text read-only until it is stored, and a text typed after it is saved", () =>
    heldSave(page, id));
  await test.step("a Note save whose answer was lost keeps the text typed after it, and the next read asks about the stored text", () =>
    lostAnswer(page, id));
}
