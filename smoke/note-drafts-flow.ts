import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";

import { NOTE_ONLY_HERE } from "../web/src/reader-text.ts";
import { signOutAndIn } from "./access-flow.ts";
import { backControl } from "./address-items.ts";
import { openedFromItsRow, reopened, saveButton, storedNote } from "./note-saves-flow.ts";
import { noteField } from "./reader-side-items.ts";
import { itemDetail, storeNote } from "./saved-item.ts";

export const DRAFTS = "threadsift.note-draft.";

const SAVED = "The saved Note.";

const STORED_DRAFT = "A draft the browser stored.";

const REFUSED_DRAFT = "A draft the browser refused to store.";

const NEWER = "A Note saved after the draft.";

export const onlyHere = (page: Page) => page.getByText(NOTE_ONLY_HERE, { exact: true });

export const refuse = (page: Page, methods: "" | "set" | "set remove"): Promise<void> =>
  page.evaluate((refused) => {
    document.documentElement.dataset["refused"] = refused;
  }, methods);

declare global {
  interface Storage {
    storeItem?: (key: string, text: string) => void;
    dropItem?: (key: string) => void;
  }
}

export function refusableDrafts(prefix: string): void {
  const own = Object.getOwnPropertyDescriptors(Storage.prototype);

  Object.defineProperties(Storage.prototype, { storeItem: own.setItem, dropItem: own.removeItem });

  const check = (method: string, key: string): void => {
    const refused = document.documentElement.dataset["refused"] ?? "";

    if (key.startsWith(prefix) && refused.includes(method)) {
      throw new DOMException("full", "QuotaExceededError");
    }
  };

  Storage.prototype.setItem = function set(key: string, text: string): void {
    check("set", key);
    this.storeItem?.(key, text);
  };
  Storage.prototype.removeItem = function remove(key: string): void {
    check("remove", key);
    this.dropItem?.(key);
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

async function start(page: Page, id: number): Promise<void> {
  await storeNote(page.request, id, SAVED);
  await page.goto("/?view=all");
  await page.evaluate(refusableDrafts, DRAFTS);
}

async function neitherReturns(page: Page, id: number): Promise<void> {
  await expect(onlyHere(page)).toHaveCount(0);
  await expect.poll(() => storedNote(page, id)).toBe(REFUSED_DRAFT);
  await storeNote(page.request, id, NEWER);
  await reopened(page, id);
  await expect(noteField(page)).toHaveValue(NEWER);
  await expect(saveButton(page)).toHaveCount(0);
}

async function refusedAfterStored(page: Page, id: number): Promise<void> {
  const note = noteField(page);

  await openedFromItsRow(page, id);
  await note.fill(STORED_DRAFT);
  await expect.poll(() => storedDrafts(page)).toBeGreaterThan(0);
  await refuse(page, "set");
  await note.fill(REFUSED_DRAFT);
  await expect(onlyHere(page)).toBeVisible();
  await reopened(page, id);
  await expect(note).toHaveValue(REFUSED_DRAFT);
  await expect(onlyHere(page)).toBeVisible();
}

async function secondDraftWins(page: Page, id: number): Promise<void> {
  await start(page, id);
  await refusedAfterStored(page, id);
  await refuse(page, "");
  await saveButton(page).click();
  await neitherReturns(page, id);
  expect(await storedDrafts(page)).toBe(0);
}

async function oldLocalDraft(page: Page, id: number): Promise<void> {
  await start(page, id);

  const { revision } = (await itemDetail(page.request, id)).note;
  const { database } = z
    .object({ database: z.string() })
    .parse(await (await page.request.get("/api/session")).json());

  await page.evaluate(
    ([key, draft]) => {
      localStorage.setItem(key, draft);
    },
    [
      `${DRAFTS}${database}.${String(id)}`,
      JSON.stringify({ body: STORED_DRAFT, revision }),
    ] as const,
  );
  await refuse(page, "set");
  await openedFromItsRow(page, id);
  await expect(noteField(page)).toHaveValue(STORED_DRAFT);
  await noteField(page).fill(REFUSED_DRAFT);
  await reopened(page, id);
  await expect(noteField(page)).toHaveValue(REFUSED_DRAFT);
  await refuse(page, "");
  await saveButton(page).click();
  await neitherReturns(page, id);
  expect(await storedDrafts(page)).toBe(0);
}

async function refusedRemoval(page: Page, id: number): Promise<void> {
  await start(page, id);
  await refusedAfterStored(page, id);
  await refuse(page, "set remove");
  await saveButton(page).click();
  await neitherReturns(page, id);
  await refuse(page, "");
}

async function goneAfterSignOut(page: Page, id: number, key: string): Promise<void> {
  await start(page, id);
  await refusedAfterStored(page, id);
  await backControl(page).click();
  await signOutAndIn(page, key);
  await openedFromItsRow(page, id);
  await expect(noteField(page)).toHaveValue(SAVED);
  await expect(saveButton(page)).toHaveCount(0);
  await refuse(page, "");
}

export async function noteDrafts(page: Page, id: number, key: string): Promise<void> {
  await test.step("a Note draft the browser refuses to store says so, comes back when the Reader opens again, and is gone with the stored one once it is saved", () =>
    secondDraftWins(page, id));
  await test.step("a refused Note draft comes back before the draft of an earlier release, and neither returns after a save", () =>
    oldLocalDraft(page, id));
  await test.step("a stored Note draft the browser refuses to remove does not come back after a save", () =>
    refusedRemoval(page, id));
  await test.step("a refused Note draft is gone after a sign-out", () =>
    goneAfterSignOut(page, id, key));
}
