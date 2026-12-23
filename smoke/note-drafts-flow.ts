import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_ONLY_HERE } from "../web/src/reader-text.ts";
import { openedFromItsRow, reopened, saveButton, storedNote } from "./note-saves-flow.ts";
import { noteField } from "./reader-side-items.ts";
import { storeNote } from "./saved-item.ts";

export const DRAFTS = "threadsift.note-draft.";

const SAVED = "The saved Note.";

const STORED_DRAFT = "A draft the browser stored.";

const REFUSED_DRAFT = "A draft the browser refused to store.";

const NEWER = "A Note saved after the draft.";

export const onlyHere = (page: Page) => page.getByText(NOTE_ONLY_HERE, { exact: true });

export const refuse = (page: Page, refused: boolean): Promise<void> =>
  page.evaluate((on) => {
    document.documentElement.dataset["refused"] = String(on);
  }, refused);

declare global {
  interface Storage {
    storeItem?: (key: string, text: string) => void;
  }
}

export function refusableDrafts(prefix: string): void {
  const own = Object.getOwnPropertyDescriptors(Storage.prototype);

  Object.defineProperty(Storage.prototype, "storeItem", own.setItem);

  Storage.prototype.setItem = function set(key: string, text: string): void {
    if (key.startsWith(prefix) && document.documentElement.dataset["refused"] === "true") {
      throw new DOMException("full", "QuotaExceededError");
    }

    this.storeItem?.(key, text);
  };
}

const storedDrafts = (page: Page): Promise<number> =>
  page.evaluate(
    (prefix) =>
      [...Object.keys(sessionStorage), ...Object.keys(localStorage)].filter((key) =>
        key.startsWith(prefix),
      ).length,
    DRAFTS,
  );

async function neitherReturns(page: Page, id: number): Promise<void> {
  await expect(onlyHere(page)).toHaveCount(0);
  await expect.poll(() => storedNote(page, id)).toBe(REFUSED_DRAFT);
  await storeNote(page.request, id, NEWER);
  await reopened(page, id);
  await expect(noteField(page)).toHaveValue(NEWER);
  await expect(saveButton(page)).toHaveCount(0);
}

export async function secondDraftWins(page: Page, id: number): Promise<void> {
  const note = noteField(page);

  await storeNote(page.request, id, SAVED);
  await page.goto("/?view=all");
  await page.evaluate(refusableDrafts, DRAFTS);
  await openedFromItsRow(page, id);
  await note.fill(STORED_DRAFT);
  await expect.poll(() => storedDrafts(page)).toBeGreaterThan(0);
  await refuse(page, true);
  await note.fill(REFUSED_DRAFT);
  await expect(onlyHere(page)).toBeVisible();
  await reopened(page, id);
  await expect(note).toHaveValue(REFUSED_DRAFT);
  await expect(onlyHere(page)).toBeVisible();
  await refuse(page, false);
  await saveButton(page).click();
  await neitherReturns(page, id);
  expect(await storedDrafts(page)).toBe(0);
}
